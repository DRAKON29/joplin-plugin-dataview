module.exports = {
	preset: 'ts-jest',
	testEnvironment: 'node',
	roots: ['<rootDir>/tests'],
	moduleNameMapper: {
		'^emoji-regex$': '<rootDir>/tests/mocks/emoji-regex.js',
	},
	transform: {
		'^.+\\.tsx?$': ['ts-jest', {
			tsconfig: {
				strict: true,
				strictPropertyInitialization: false,
				target: 'es2017',
				lib: ['es2021', 'dom'],
				module: 'commonjs',
				esModuleInterop: true,
				useUnknownInCatchVariables: false,
				skipLibCheck: true,
			},
		}],
	},
};
