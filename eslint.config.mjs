import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  { ignores: ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/next-env.d.ts", "server/src/shared/**", "server/uploads/**", "docs/**"] },
  ...nextVitals,
  ...nextTypescript,
  {
    settings: { next: { rootDir: "client" } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // Error handling and the API tests still use `any` in many places. Tighten this file by file.
      "@typescript-eslint/no-explicit-any": "off",
      // These rules prepare code for the React Compiler, which this app does not use. The canvas keeps
      // pointer state in refs and draws outside of React on purpose.
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      // Leaving a board loads the next page in full, which resets the shared store and the socket.
      "@next/next/no-location-assign-relative-destination": "off",
      // The font is loaded in the root layout, so it covers every page.
      "@next/next/no-page-custom-font": "off"
    }
  },
  {
    // One-off measuring scripts, kept as evidence for the chosen AI prompts.
    files: ["server/scripts/sketch-probe*.mjs"],
    rules: { "@typescript-eslint/no-unused-vars": "off" }
  }
];

export default config;
