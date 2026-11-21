import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      'out/**',
      'node_modules/**',
      'functions/**',
      'emulator-tests/**',
      'next-env.d.ts',
      // Exact copy of the Sales App's js/i18n.js, and the shop's language lists (same format)
      'src/lib/i18n.js',
      'src/lib/i18n/**',
    ],
  },
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Leaving fields out with a rest pattern (const {a, ...rest} = x) is intentional.
      '@typescript-eslint/no-unused-vars': ['error', {ignoreRestSiblings: true}],
      // The site is a static export with image optimisation off, so next/image adds nothing.
      '@next/next/no-img-element': 'off',
      // Kept visible as warnings: these effects reset state when the account or role changes.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
];

export default eslintConfig;
