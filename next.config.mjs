/** @type {import('next').NextConfig} */
const nextConfig = {
  // Imagem Docker da VPS (Dockerfile define BUILD_STANDALONE=1). Na Vercel quebra o build, entao fica desligado.
  ...(process.env.BUILD_STANDALONE === '1' ? { output: 'standalone' } : {}),
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '5mb',
    },
  },
};

export default nextConfig;
