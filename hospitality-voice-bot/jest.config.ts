import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir:              '.',
  testRegex:            '.*\\.spec\\.ts$',
  transform:            { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom:  ['libs/**/*.ts', 'apps/**/*.ts', '!**/*.module.ts', '!**/index.ts'],
  coverageDirectory:    './coverage',
  testEnvironment:      'node',
  moduleNameMapper: {
    // Mọi lib theo quy ước libs/<tên>/src (giống paths trong tsconfig.json).
    '^@app/([a-z-]+)(.*)$': '<rootDir>/libs/$1/src$2',
  },
  globals: {
    'ts-jest': {
      tsconfig: {
        module:           'commonjs',
        moduleResolution: 'node',
      },
    },
  },
};

export default config;
