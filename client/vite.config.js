import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  const shellPort = process.env.PORT;
  const backendPort = Number(shellPort || fileEnv.PORT) || 3333;
  const backendUrl = process.env.VITE_BACKEND_URL
    || (shellPort ? `http://localhost:${backendPort}` : fileEnv.VITE_BACKEND_URL)
    || `http://localhost:${backendPort}`;
  const devPort = Number(process.env.VITE_DEV_PORT || fileEnv.VITE_DEV_PORT) || 5173;

  return {
    plugins: [tailwindcss(), react()],
    root: "client",
    envDir: process.cwd(),
    server: {
      port: devPort,
      proxy: {
        "/api": backendUrl,
        "/socket.io": {
          target: backendUrl,
          ws: true,
        },
      },
    },
    build: {
      outDir: "../dist",
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          main: "client/index.html",
          overlay: "client/overlay.html",
        },
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/")) {
              return "vendor-react";
            }
            if (id.includes("node_modules/socket.io-client")) {
              return "vendor-socketio";
            }
          },
        },
      },
    },
  };
});
