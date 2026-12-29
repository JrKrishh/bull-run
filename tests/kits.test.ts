// The ability table must know every character and every ability the rest of the app knows.
import { expect, it } from 'vitest';
import { titleCase } from '../src/data.ts';
import { KITS, OWNERS } from '../src/kits.ts';
import { AGENTS } from '../src/net.ts';
import { ABILITIES } from '../src/utility.ts';

it('has three abilities or more for every character', () => { for (const a of AGENTS) expect(KITS[titleCase(a)]?.length ?? 0, a).toBeGreaterThanOrEqual(3); });
it('gives every ability of the utility screen to the same character', () => { for (const [ab, { agent }] of Object.entries(ABILITIES)) expect(KITS[titleCase(agent)].some(t => t.ab === ab), `${agent} ${ab}`).toBe(true); });
it('has no two abilities with one name', () => { for (const [name, l] of OWNERS) expect(l, name).toHaveLength(1); });
