import tseslint from "typescript-eslint";

// Project baseline: rules that fight this codebase's style (DOM rendering,
// AST walking, an explicit transition table) more than they catch defects.
const currentCodebaseBaselineRules = {
  "@typescript-eslint/consistent-type-definitions": "off",
  "@typescript-eslint/no-confusing-void-expression": "off",
  "@typescript-eslint/no-unnecessary-condition": "off",
  "@typescript-eslint/prefer-nullish-coalescing": "off",
  "@typescript-eslint/strict-boolean-expressions": "off",
  complexity: "off",
  "max-lines": "off",
  "max-lines-per-function": "off",
  "max-params": "off",
  "n/no-unsupported-features/node-builtins": "off",
  "n/no-unpublished-import": "off",
  "perfectionist/sort-exports": "off",
  "perfectionist/sort-imports": "off",
  "perfectionist/sort-interfaces": "off",
  "perfectionist/sort-modules": "off",
  "perfectionist/sort-named-exports": "off",
  "perfectionist/sort-named-imports": "off",
  "perfectionist/sort-object-types": "off",
  "perfectionist/sort-objects": "off",
  "perfectionist/sort-sets": "off",
  "perfectionist/sort-switch-case": "off",
  "perfectionist/sort-union-types": "off",
  "security/detect-object-injection": "off",
  "sonarjs/cognitive-complexity": "off",
  "sonarjs/no-duplicate-string": "off",
  "unicorn/consistent-function-scoping": "off",
};

export function projectOverridePolicies() {
  return [
    {
      files: [
        "src/**/*.ts",
        "test/**/*.ts",
        "examples/basic/src/**/*.ts",
        "examples/basic/vite.config.ts",
      ],
      rules: currentCodebaseBaselineRules,
    },
    {
      files: ["**/*.test.ts", "test/**/*.ts"],
      rules: {
        ...tseslint.configs.disableTypeChecked.rules,
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-non-null-assertion": "off",
        // Tests set static fixtures, toggle VITEST around their own dev
        // server and read fixture files by path.
        "n/no-process-env": "off",
        "no-unsanitized/property": "off",
        "require-atomic-updates": "off",
        "security/detect-non-literal-fs-filename": "off",
        "security/detect-non-literal-regexp": "off",
        ...currentCodebaseBaselineRules,
      },
    },
    {
      files: [
        "**/*.{config,conf}.{js,cjs,mjs,ts}",
        "**/*.config.{js,cjs,mjs,ts}",
        "**/scripts/**/*.{js,cjs,mjs,ts}",
        "eslint.config.mjs",
      ],
      rules: {
        ...tseslint.configs.disableTypeChecked.rules,
        "n/no-process-env": "off",
        "no-console": "off",
        "no-restricted-syntax": "off",
        "security/detect-non-literal-fs-filename": "off",
        ...currentCodebaseBaselineRules,
      },
    },
  ];
}
