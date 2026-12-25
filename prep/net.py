"""Trains the model behind "Call the match" on local-data/train (made by prep/train.ts).

  python prep/net.py tune    train on the first 40% of the matches, look at 40-70% (choose settings here: d=160 layers=4 drop=0.1 lr=0.001 epochs=8)
  python prep/net.py walk    one model per tenth of the matches, each trained on the matches before it only, going on from the one before; writes
                             local-data/net/ for the app. from=3 goes on with the fourth after a stop, out= writes somewhere else to compare first

Needs PyTorch, a small graphics card is enough. Nothing leaves this machine."""
import json, math, sys, time
from pathlib import Path
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

DIR = Path('local-data/train'); META = json.loads((DIR / 'meta.json').read_text()); N = META['rows']; DEV = 'cuda' if torch.cuda.is_available() else 'cpu'
P, E, NE, G = META['PLAYER'], META['EVENT'], META['EVENTS'], META['GLOBAL']; MAPS = META['maps']; Z = sum(len(m['places']) for m in MAPS)
CENTRE = torch.zeros(Z, 2); OWN = torch.zeros(len(MAPS), Z, dtype=torch.bool); SITES = torch.zeros(len(MAPS), 3, dtype=torch.bool)
for i, m in enumerate(MAPS):
    b = m['base']; CENTRE[b:b + len(m['places'])] = torch.tensor(m['places']); OWN[i, b:b + len(m['places'])] = True; SITES[i, m['sites']] = True

def waves(xy):  # a place on the map as waves of 256 m down to 4 m, so that a metre matters
    f = 2 * math.pi / torch.tensor([256., 128, 64, 32, 16, 8, 4], device=xy.device); a = xy.unsqueeze(-1) * f
    return torch.cat([a.sin(), a.cos()], -1).flatten(-2)

class Block(nn.Module):
    def __init__(s, d, h, drop):
        super().__init__(); s.h = h; s.n1 = nn.LayerNorm(d); s.n2 = nn.LayerNorm(d); s.qkv = nn.Linear(d, 3 * d); s.out = nn.Linear(d, d); s.a = nn.Linear(d, 2 * d); s.b = nn.Linear(2 * d, d); s.drop = drop
    def forward(s, x, keep):
        B, T, D = x.shape; q, k, v = s.qkv(s.n1(x)).view(B, T, 3, s.h, D // s.h).permute(2, 0, 3, 1, 4)
        y = F.scaled_dot_product_attention(q, k, v, attn_mask=keep[:, None, None, :], dropout_p=s.drop if s.training else 0).transpose(1, 2).reshape(B, T, D)
        x = x + F.dropout(s.out(y), s.drop, s.training); return x + F.dropout(s.b(F.gelu(s.a(s.n2(x)), approximate='tanh')), s.drop, s.training)

class Net(nn.Module):
    """Ten players, the latest abilities and kills, and the round itself look at each other; each player then says where they will be."""
    def __init__(s, d=160, h=4, layers=4, drop=0.1, mix=5):
        super().__init__(); s.cfg = dict(d=d, h=h, layers=layers, drop=drop, mix=mix); s.mix = mix
        s.agent = nn.Embedding(META['agents'] + 1, d); s.gun = nn.Embedding(META['guns'] + 1, d); s.zone = nn.Embedding(Z + 1, d); s.map = nn.Embedding(len(MAPS), d); s.slot = nn.Embedding(5, d); s.at = nn.Embedding(4, d); s.kind = nn.Embedding(6, d)  # kind: attacker, defender, their ability, our ability, their death, our death
        s.p = nn.Linear(21 + 28, d); s.e = nn.Linear(4 + 28, d); s.g = nn.Linear(G - 2 + 28, d); s.blocks = nn.ModuleList(Block(d, h, drop) for _ in range(layers)); s.norm = nn.LayerNorm(d)
        s.where = nn.Linear(d, 2 * d); s.place = nn.Embedding(Z, d); s.bias = nn.Parameter(torch.zeros(2, Z)); s.move = nn.Linear(d, mix * 4); s.site = nn.Linear(d, 3); s.soon = nn.Linear(d, 1); s.win = nn.Linear(d, 1)
        for m in (s.agent, s.gun, s.zone, s.map, s.slot, s.at, s.kind, s.place): nn.init.normal_(m.weight, std=0.05)
        for k, v in dict(centre=CENTRE, own=OWN, sites=SITES).items(): s.register_buffer(k, v, persistent=False)
    def forward(s, x):
        B = len(x); p = x[:, :10 * P].view(B, 10, P); e = x[:, 10 * P:10 * P + NE * E].view(B, NE, E); g = x[:, 10 * P + NE * E:]; m = g[:, 0].long(); M = s.map(m)
        alive = p[..., 0] > 0; pf = torch.cat([p[..., 3:11], p[..., 13:14], p[..., 15:25], p[..., 11:13] / 100, waves(p[..., 11:13]) * p[..., 10:11]], -1)
        side = torch.arange(10, device=x.device).ge(5).long()
        tp = s.p(pf) + s.agent(p[..., 1].long()) + s.gun(p[..., 2].long()) + s.zone(p[..., 14].long()) + s.kind(side) + M[:, None]
        k = e[..., 0].long(); te = s.e(torch.cat([e[..., 4:7], e[..., 9:10], waves(e[..., 2:4]) * e[..., 9:10]], -1)) + s.agent(e[..., 7].long()) + s.slot(e[..., 8].long()) + s.kind((k * 2 + e[..., 1].long()).clamp(max=5)) + M[:, None]
        tg = s.g(torch.cat([g[:, 1:4], g[:, 5:7] / 100, g[:, 7:], waves(g[:, 5:7]) * g[:, 2:3]], -1)) + s.at(g[:, 4].long()) + M
        t = torch.cat([tg[:, None], tp, te], 1); keep = torch.cat([torch.ones(B, 1, dtype=torch.bool, device=x.device), alive, k > 0], 1)
        for b in s.blocks: t = b(t, keep)
        t = s.norm(t); c, q = t[:, 0], t[:, 1:11]
        w = s.where(q).view(B, 10, 2, -1); z = torch.einsum('bphd,zd->bphz', w, s.place.weight) + s.bias; z = z.masked_fill(~s.own[m][:, None, None], -1e4)  # ten and five seconds ahead
        return z, s.move(q).view(B, 10, s.mix, 4), s.site(c).masked_fill(~s.sites[m], -1e4), s.soon(c)[:, 0], s.win(c)[:, 0]

def spread(mv, at, to):  # how likely the true spot is under a few round clouds around where the player stands
    d = (at[..., None, :] + 10 * mv[..., 1:3] - to[..., None, :]).pow(2).sum(-1); ls = mv[..., 3].clamp(-1, 3.5); return -torch.logsumexp(F.log_softmax(mv[..., 0], -1) - 2 * ls - d / (2 * torch.exp(2 * ls)), -1)
def arrow(mv, at):  # the centre with the most of the clouds within reach of it
    c = at[..., None, :] + 10 * mv[..., 1:3]; w = F.softmax(mv[..., 0], -1); s2 = torch.exp(2 * mv[..., 3].clamp(-1, 3.5)); d = (c[..., None, :] - c[..., None, :, :]).pow(2).sum(-1)
    v = (w[..., None, :] / (s2[..., None, :] + 49) * torch.exp(-d / (2 * (s2[..., None, :] + 49)))).sum(-1); return c.gather(-2, v.argmax(-1)[..., None, None].expand(*c.shape[:-2], 1, 2))[..., 0, :]

def losses(net, x, y, smooth=0.0):
    z, mv, site, soon, win = net(x); pl = y[:, :60].view(-1, 10, 2, 3); lab = pl[..., 0].long(); see = (x[:, :10 * P].view(-1, 10, P)[..., 10] > 0); ok = (lab >= 0) & see[..., None]
    L = {'ten': F.cross_entropy(z[:, :, 0][ok[..., 0]], lab[..., 0][ok[..., 0]]), 'five': F.cross_entropy(z[:, :, 1][ok[..., 1]], lab[..., 1][ok[..., 1]])}
    at = x[:, :10 * P].view(-1, 10, P)[..., 11:13]; L['move'] = spread(mv[ok[..., 0]], at[ok[..., 0]], pl[:, :, 0, 1:][ok[..., 0]]).mean()
    s = y[:, 60].long(); o = s >= 0; L['site'] = F.cross_entropy(site[o], s[o]); h = y[:, 61]; o = h >= 0; L['soon'] = F.binary_cross_entropy_with_logits(soon[o], h[o]); L['win'] = F.binary_cross_entropy_with_logits(win, y[:, 62]); return L
WEIGHT = dict(ten=1, five=0.4, move=0.3, site=0.35, soon=0.5, win=0.1)

class Data:
    def __init__(s):
        s.x = np.memmap(DIR / 'x.bin', np.float16, 'r', shape=(N, META['INPUT'])); s.y = np.memmap(DIR / 'y.bin', np.float16, 'r', shape=(N, META['LABEL'])); s.i = np.fromfile(DIR / 'index.bin', np.int32).reshape(N, 5); s.x = np.array(s.x); s.y = np.array(s.y)
        s.xt = torch.from_numpy(s.x).to(DEV); s.yt = torch.from_numpy(s.y).to(DEV)  # 0.7 GB: on the graphics card once, not a batch at a time
    def rows(s, a, b): g = s.i[:, 0] / META['games']; return np.flatnonzero((g >= a) & (g < b))
    def batch(s, r): r = torch.as_tensor(r, device=DEV); return s.xt[r].float(), s.yt[r].float()

@torch.no_grad()
def look(net, data, rows, every=4):
    net.eval(); rows = rows[::every]; T = {}; add = lambda k, v, n: T.__setitem__(k, T.get(k, np.zeros(2)) + np.array([float(v), float(n)]))
    for i in range(0, len(rows), 4096):
        x, y = data.batch(rows[i:i + 4096]); z, mv, site, soon, win = net(x); p = x[:, :10 * P].view(-1, 10, P); pl = y[:, :60].view(-1, 10, 2, 3); lab = pl[:, :, 0, 0].long(); g = x[:, 10 * P + NE * E:]; plant = g[:, 2] > 0
        ok = (lab >= 0) & (p[..., 10] > 0) & (p[..., 13] <= 0.6); t = g[:, 1] * 100
        for name, w in (('', ok & ~plant[:, None]), ('after ', ok & plant[:, None])):
            pr = z[:, :, 0].softmax(-1); top = pr.topk(3, -1); l = lab[w]; add(name + 'first', (top.indices[w][:, 0] == l).sum(), len(l)); add(name + 'three', (top.indices[w] == l[:, None]).any(1).sum(), len(l)); add(name + 'stay', (p[..., 14].long()[w] - 1 == l).sum(), len(l)); add(name + 'said', top.values[w][:, 0].sum(), len(l))
            add(name + 'loss', F.cross_entropy(z[:, :, 0][w], l, reduction='sum'), len(l)); a = arrow(mv, p[..., 11:13]); add(name + '10m', ((a[w] - pl[:, :, 0, 1:][w]).norm(dim=-1) <= 10).sum(), len(l))
        s = y[:, 60].long()
        for lo, hi in ((0, 10), (10, 30), (30, 50), (50, 100)):
            w = (s >= 0) & (t >= lo) & (t < hi) & (t < 95); add(f'site {lo}', (site[w].argmax(-1) == s[w]).sum(), w.sum()); add(f'site {lo} said', site[w].softmax(-1).max(-1).values.sum(), w.sum())
        w = s >= 0; add('site loss', F.cross_entropy(site[w], s[w], reduction='sum'), w.sum()); h = y[:, 61]; w = h >= 0; add('soon brier', (soon[w].sigmoid() - h[w]).pow(2).sum(), w.sum()); add('win brier', (win.sigmoid() - y[:, 62]).pow(2).sum(), len(y))
    return {k: round(v[0] / max(1, v[1]), 4) for k, v in T.items()}

def fit(net, data, rows, epochs, lr, size=1024, val=None, wd=0.05, log=print):
    rng = np.random.default_rng(5); steps = epochs * (len(rows) // size); opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=wd, betas=(0.9, 0.98), fused=DEV == 'cuda'); warm = min(500, steps // 10); sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda i: min(1, (i + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(1, i / steps))))
    ema = Net(**net.cfg).to(DEV); ema.load_state_dict(net.state_dict()); t0 = time.time(); step = 0
    for ep in range(epochs):
        net.train(); order = torch.as_tensor(rng.permutation(rows), device=DEV); run = {}
        for i in range(0, len(order) - size + 1, size):
            x, y = data.batch(order[i:i + size])
            L = losses(net, x, y); loss = sum(WEIGHT[k] * v for k, v in L.items()); opt.zero_grad(set_to_none=True); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step(); sched.step(); step += 1
            with torch.no_grad(): torch._foreach_lerp_(list(ema.parameters()), list(net.parameters()), 1 - min(0.999, (step + 1) / (step + 10)))
            if step % 50 == 0:
                for q, v in L.items(): run.setdefault(q, []).append(v.item())
        log(json.dumps({'epoch': ep + 1, 's': round(time.time() - t0), **{k: round(float(np.mean(v)), 3) for k, v in run.items()}}), flush=True)
        if val is not None: log('   ', json.dumps(look(ema, data, val)), flush=True)
    return ema

def pack(net, file):  # for the app: src/net.ts reads it back
    w = {k: v.detach().cpu().float().numpy() for k, v in net.state_dict().items() if not k.startswith('win')}; Path(file).with_suffix('.bin').write_bytes(b''.join(v.astype(np.float16).tobytes() for v in w.values()))
    Path(file).with_suffix('.json').write_text(json.dumps({**{k: net.cfg[k] for k in ('d', 'h', 'layers', 'mix')}, 'maps': [{'name': m['name'], 'base': m['base'], 'places': len(m['places']), 'sites': m['sites']} for m in MAPS], 'shape': [[k, int(v.size)] for k, v in w.items()]}))

if __name__ == '__main__':
    torch.manual_seed(5); data = Data(); how = sys.argv[1]; opts = dict(a.split('=') for a in sys.argv[2:])
    if how == 'tune':
        cfg = {k: (float if k == 'drop' else int)(opts[k]) for k in ('d', 'h', 'layers', 'drop', 'mix') if k in opts}; net = Net(**cfg).to(DEV); print(sum(p.numel() for p in net.parameters()), 'weights', opts, flush=True)
        ema = fit(net, data, data.rows(0, 0.4), int(opts.get('epochs', 8)), float(opts.get('lr', 1e-3)), val=data.rows(0.4, 0.7), wd=float(opts.get('wd', 0.05))); torch.save({'cfg': ema.cfg, 'state': ema.state_dict()}, DIR / f"tune-{opts.get('name', 'a')}.pt")
    if how == 'walk':
        cuts = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]; out = Path(opts.get('out', 'local-data/net')); out.mkdir(exist_ok=True); start = int(opts.get('from', 0)); blocks = json.loads((out / 'blocks.json').read_text())[:start] if start else []; net = Net().to(DEV)
        if start: net.load_state_dict(torch.load(DIR / f'walk-{start - 1}.pt', map_location=DEV)['state'])
        for k, cut in list(enumerate(cuts))[start:]:
            net = fit(net, data, data.rows(0, cut), 2 if k else 8, 5e-4 if k else 1e-3); torch.save({'cfg': net.cfg, 'state': net.state_dict()}, DIR / f'walk-{k}.pt'); pack(net, out / f'{k}'); new = data.i[data.rows(cut, 1.01)]
            blocks.append({'file': str(k), 'from': {m['name']: int(new[new[:, 4] == i, 1].min()) for i, m in enumerate(MAPS) if (new[:, 4] == i).any()}}); (out / 'blocks.json').write_text(json.dumps(blocks))
            if cut < 0.7: print('trained up to', cut, 'looking at the next tenth', json.dumps(look(net, data, data.rows(cut, cut + 0.1), 2)), flush=True)  # the last 30% are for prep/ahead.ts alone
        with torch.no_grad(): r = data.rows(cuts[-1], 1.01)[::4001][:12]; x, _ = data.batch(r); z, _, site, soon, _ = net.eval()(x); z = z[:, :, 0].softmax(-1).cpu(); site = site.softmax(-1).cpu(); soon = soon.sigmoid().cpu()
        (out / 'check.json').write_text(json.dumps({'file': blocks[-1]['file'], 'rows': [{'x': data.x[j].astype(float).tolist(), 'place': z[i].numpy().round(5).tolist(), 'site': site[i].tolist(), 'soon': float(soon[i])} for i, j in enumerate(r)]}))  # for the test that the app's own sums (src/net.ts) come to the same
