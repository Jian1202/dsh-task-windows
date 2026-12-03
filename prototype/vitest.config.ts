import { defineConfig, mergeConfig } from 'vitest/config'
import webConfig from '../../vitest.web.config.ts'

export default mergeConfig(webConfig, defineConfig({
  test: { include: ['.artifacts/task-window-exploration/web.e2e.ts'] },
}))
