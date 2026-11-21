// webServer 的兼容适配：路由注册的薄包装，不含业务。

/** 注册 fenced 前缀路由；宿主没有 webServer 服务时返回 null。 */
export function registerPrefixRoute(webServer, options) {
  if (webServer === null || typeof webServer !== 'object' || typeof webServer.register !== 'function') return null
  return webServer.register({
    kind: 'prefix',
    path: options?.path ?? '',
    handler: options?.handler,
  })
}
