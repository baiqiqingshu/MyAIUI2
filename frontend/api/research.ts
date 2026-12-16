// 旧的部署端云端检索接口已下架。
// Web 版现由浏览器使用本机保存的 TinyFish Key 检索，并用当前绑定的模型归纳；
// 保留此响应只为让旧客户端得到明确提示，不再读取任何服务端密钥或代理上游请求。
export const config = { maxDuration: 5 }

const response = {
  code: 'research-retired',
  error: '云端检索已改为浏览器端显式检索，不再使用此服务端接口，请刷新页面。',
}

export default {
  async fetch(): Promise<Response> {
    return Response.json(response, {
      status: 410,
      headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    })
  },
}
