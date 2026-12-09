import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  transpilePackages: ['@learn/sandbox'],
  // Браузер звертається до /api/* на тому ж origin, Next проксіює запити до NestJS.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        // Пісочниця (iframe з sandbox="allow-scripts") має «нульове» походження, тож її модулі
        // завантажуються як cross-origin — потрібен CORS. no-cache: файли перезбираються з тими ж іменами.
        source: '/sandbox/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
    ];
  },
};

export default nextConfig;
