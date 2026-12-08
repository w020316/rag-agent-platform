/**
 * 常规构建（Vercel 主线路）：默认 Next 服务端托管，行为不变。
 * 静态导出构建（Render 静态站，国内直连线路）：
 *   STATIC_EXPORT=true npm run build  →  output: "export" + trailingSlash，
 *   产物输出到 out/，配合 Render 静态站的 pretty URL / 目录索引可访问 /chat、/kb 等路由。
 * 本应用全部路由均为客户端组件（○ Static），无服务端特性，可安全静态导出。
 */
const isStaticExport = process.env.STATIC_EXPORT === "true";

/** @type {import('next').NextConfig} */
const nextConfig = isStaticExport
  ? {
      output: "export",
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : {};

export default nextConfig;
