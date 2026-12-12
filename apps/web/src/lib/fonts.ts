import localFont from 'next/font/local';
import { Noto_Serif_Bengali } from 'next/font/google';

const notoSerifBengali = Noto_Serif_Bengali({
  variable: '--font-noto',
  subsets: ['bengali', 'latin'],
  display: 'swap',
});

const bornomala = localFont({
  src: '../fonts/bornomala-vintage.ttf',
  weight: '400',
  variable: '--font-bornomala',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
});

export const fontVariables = notoSerifBengali.variable + ' ' + bornomala.variable;
