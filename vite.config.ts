import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 3000,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    tanstackStart({
      providerEnvironmentName: 'ssr',
      serverFns: {
        generateFunctionId: ({ variableName }) => variableName,
      },
      compilerTransforms: [
        {
          name: 'ensure-server-fn-discovery',
          imports: [{ libName: '@tanstack/react-start', rootExport: 'createServerFn' }],
          detect: /\bcreateServerFn\b/,
          transform: () => {},
        },
      ],
    } as any),
    viteReact(),
    tailwindcss(),
    nitro({
      traceDeps: ['playwright-core', '@sparticuz/chromium'],
      vercel: {
        functions: {
          maxDuration: 60,
        },
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('react-dom')) {
              return 'vendor-react'
            }
            if (id.includes('lucide-react')) {
              return 'vendor-lucide'
            }
            if (id.includes('@tanstack')) {
              return 'vendor-tanstack'
            }
            return 'vendor'
          }
        },
      },
    },
  },
  environments: {
    ssr: {
      build: {
        rollupOptions: {
          input: './src/server.ts',
        },
      },
    },
  },
})