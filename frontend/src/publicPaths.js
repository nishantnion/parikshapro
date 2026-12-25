// Screens a signed-out visitor is allowed to be on. The api client's 401 handler must not
// hard-redirect from any of these: a payment-gateway reviewer or a signed-out student reading
// /privacy would otherwise be thrown to /login by a background request.
export const LEGAL_PATHS = ['/privacy', '/terms', '/refund', '/contact', '/about', '/pricing'];
export const PUBLIC_PATHS = ['/intro', '/download', '/login', '/register', '/forgot-password', '/reset-password', ...LEGAL_PATHS];

export const isPublicPath = (pathname) => PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`));
