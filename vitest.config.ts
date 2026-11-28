import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['server/**/*.test.ts','src/**/*.test.ts'],testTimeout:15000,hookTimeout:60000,fileParallelism:false}});
