import type { Metadata } from 'next';

import './globals.css';



export const metadata: Metadata = {
  title: 'VBot Admin — Hospitality AI',
  description: 'Quản trị hệ thống voice chatbot khách sạn',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="font-sans">{children}</body>
    </html>
  );
}
