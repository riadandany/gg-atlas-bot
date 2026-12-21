import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "server/**",
      "drizzle/**",
      "shared/**",
      "client/public/**",
      "vite.config.ts",
      "client/src/pages/ComponentShowcase.tsx",
      "client/src/components/ui/**",
      "client/src/components/AIChatBox.tsx",
      "client/src/components/DashboardLayout.tsx",
      "client/src/components/DashboardLayoutSkeleton.tsx",
      "client/src/components/ErrorBoundary.tsx",
      "client/src/components/ManusDialog.tsx",
      "client/src/components/Map.tsx",
      "client/src/_core/**",
      "client/src/contexts/**",
      "client/src/hooks/**",
      "client/src/const.ts",
      "client/src/lib/trpc.ts",
      "client/src/lib/utils.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["client/src/**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  }
);
