import type { NextConfig } from 'next';
const config: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return ['/admin/categories', '/admin/posts', '/admin/posts/:id'].map((source) => ({
      source,
      destination: '/',
    }));
  },
};
export default config;
