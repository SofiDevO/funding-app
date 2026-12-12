

export const SITE_TITLE = 'SofiFunding';
export const SITE_DESCRIPTION = 'Desarrollo web';

// Todos los precios de la app se expresan en pesos mexicanos.
export const MIN_DONATION_AMOUNT_MXN = 10;
export const MIN_TIP_PRICE_MXN = 10;
export const MAX_TIP_PRICE_MXN = 19_980;
export const MAX_TIP_ORDER_QUANTITY = 20;

// Montos sugeridos definidos en pesos mexicanos. Los tres primeros coinciden
// con los umbrales de tier (10/50/100) de src/lib/tier-colors.ts.
export const SUGGESTED_AMOUNTS = [10, 50, 100, 200];

// Datos legales compartidos por /privacidad y /terminos.
// Cambiar aqui si el correo de contacto o el domicilio cambian.
export const LEGAL_ENTITY = 'SofiDev';
export const LEGAL_SITE_URL = 'https://funding.sofidev.top';
export const LEGAL_CONTACT_EMAIL = 'sofidev.contact@gmail.com';
export const LEGAL_LOCATION = 'México';
export const LEGAL_LAST_UPDATED = '6 de diciembre de 2026';
