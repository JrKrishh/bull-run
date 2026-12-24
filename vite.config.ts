import { defineConfig } from 'vite';

// local-data/ holds thousands of generated files: watching them slows the server and reloads the page during prep.
export default defineConfig({ server: { watch: { ignored: ['**/local-data/**'] } } });
