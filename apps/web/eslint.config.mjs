import next from 'eslint-config-next';

const config = [...next, { ignores: ['.next/**', 'public/vendor/**', 'playwright-report/**', 'test-results/**'] }];
export default config;
