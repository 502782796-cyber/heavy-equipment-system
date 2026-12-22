import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    minify: false,           // 不压缩，减少内存
    sourcemap: false,        // 不使用 source map
    rollupOptions: {
      output: {
        manualChunks: undefined  // 不要手动分割 chunk
      }
    }
  }
})
