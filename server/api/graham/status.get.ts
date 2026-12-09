import { hub } from '../../utils/hub'
import { statusDesde } from '../../utils/status'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) return {}
  return statusDesde(hub.snapshot)
})
