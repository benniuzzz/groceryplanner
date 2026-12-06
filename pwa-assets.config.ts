import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

const iconBackground = '#0b624c'

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: {
      ...minimal2023Preset.maskable,
      // The bag already fits within the center 80% circle of the source icon.
      padding: 0,
      resizeOptions: {
        ...minimal2023Preset.maskable.resizeOptions,
        background: iconBackground,
      },
    },
    apple: {
      ...minimal2023Preset.apple,
      resizeOptions: {
        ...minimal2023Preset.apple.resizeOptions,
        background: iconBackground,
      },
    },
  },
})
