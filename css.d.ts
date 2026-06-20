// Ambient declaration for global CSS side-effect imports (e.g. `import "./globals.css"`).
// Next's generated types don't cover plain .css side-effect imports under the
// TypeScript version in use, so we declare it explicitly. This project uses
// Tailwind (no CSS Modules), so a bare side-effect module declaration is safe.
declare module '*.css';
