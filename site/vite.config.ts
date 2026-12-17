import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Nothing is inlined as a data: address, so the site's content security policy can stay strict.
export default defineConfig({ plugins: [react()], build: { assetsInlineLimit: 0 } });
