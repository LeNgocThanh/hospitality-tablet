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
    '^@app/shared(.*)$':    '<rootDir>/libs/shared/src$1',
    '^@app/stt(.*)$':       '<rootDir>/libs/stt/src$1',
    '^@app/tts(.*)$':       '<rootDir>/libs/tts/src$1',
    '^@app/llm(.*)$':       '<rootDir>/libs/llm/src$1',
    '^@app/rag(.*)$':       '<rootDir>/libs/rag/src$1',
    '^@app/hotel(.*)$':     '<rootDir>/libs/hotel/src$1',
    '^@app/analytics(.*)$': '<rootDir>/libs/analytics/src$1',
    '^@app/webhook(.*)$':   '<rootDir>/libs/webhook/src$1',
    '^@app/scenario(.*)$':  '<rootDir>/libs/scenario/src$1',
    '^@app/restaurant(.*)$': '<rootDir>/libs/restaurant/src$1',
    '^@app/vietqr(.*)$':    '<rootDir>/libs/vietqr/src$1',
    '^@app/laundry(.*)$':   '<rootDir>/libs/laundry/src$1',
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
