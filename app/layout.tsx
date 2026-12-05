import type { Metadata } from 'next';
import '@fontsource-variable/manrope';
import '@fontsource-variable/golos-text';
import './globals.css';

export const metadata: Metadata = {
  title: 'Пауза — тренажёр ответов',
  description: 'Потренируйтесь отвечать на раздражающие реплики в рабочих и личных ситуациях.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
