import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src/api/schema.d.ts", "src/api/openapi.json", "uat/uat-fixture.mjs"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      // Intentional empty catches are used throughout (best-effort localStorage /
      // BroadcastChannel / clipboard ops that must never throw); allow them.
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    // shadcn/ui convention exports cva variants alongside components; fast
    // refresh granularity doesn't matter for these vendored files.
    files: ["src/components/ui/**"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    files: ["uat/**/*.uat.mjs"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.object.name='uat'][callee.property.name=/^(signIn|newPerson)$/]",
          message:
            "Use signIn(uat) or newPerson(uat) from ./sign-in.mjs: they wait until the sign-in has finished and for saves before a page is left.",
        },
      ],
    },
  },
  eslintPluginPrettier,
);
