/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone', // so na branch vps: imagem Docker enxuta (ver Dockerfile)
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '5mb',
    },
  },
};

export default nextConfig;
