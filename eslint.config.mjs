import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default [
  {
    ignores: [
      '.next/**',
      'out/**',
      'node_modules/**',
      'functions/**',
      'emulator-tests/**',
      'next-env.d.ts',
    ],
  },
  ...nextVitals,
  ...nextTs,
];
