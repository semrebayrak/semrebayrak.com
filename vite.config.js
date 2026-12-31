import { defineConfig } from 'vite'

export default defineConfig({
  // the contact form's EmailJS ids keep the names they already have on Vercel
  envPrefix: ['VITE_', 'REACT_APP_'],
  build: { outDir: 'build', target: 'es2022', chunkSizeWarningLimit: 900 },
})
