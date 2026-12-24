import { defineConfig } from 'vite';
import { strategist } from './server/strategist.ts';

// local-data/ holds thousands of generated files: watching them slows the server and reloads the page during prep.
export default defineConfig({ plugins: [strategist()], server: { watch: { ignored: ['**/local-data/**'] } } });
