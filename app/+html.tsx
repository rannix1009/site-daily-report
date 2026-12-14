import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { AppTheme, WEB_APP_MAX_WIDTH } from '@/constants/app-theme';

const appFrame = `
  body {
    margin: 0;
    background: ${AppTheme.panelDeep};
    color-scheme: dark;
    accent-color: ${AppTheme.primaryFill};
  }
  #root {
    width: 100%;
    max-width: ${WEB_APP_MAX_WIDTH}px;
    margin-inline: auto;
    background: ${AppTheme.bg};
  }
  body > div:not(#root) [aria-modal="true"] {
    width: 100%;
    max-width: ${WEB_APP_MAX_WIDTH}px;
    margin-inline: auto;
  }
  @media (min-width: ${WEB_APP_MAX_WIDTH + 2}px) {
    #root { box-shadow: 0 0 0 1px ${AppTheme.hairline}, 0 0 36px rgba(0, 0, 0, 0.35); }
  }
`;

export default function RootHtml({ children }: PropsWithChildren) {
  return (
    <html lang="zh-Hant">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content={AppTheme.surface} />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: appFrame }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
