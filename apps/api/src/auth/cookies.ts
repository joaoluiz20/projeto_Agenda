import type { FastifyReply } from 'fastify';
import type { AppConfig } from '../config.js';

export const SESSION_COOKIE_SECURE = '__Host-session';
export const SESSION_COOKIE_PLAIN = 'session';
export const CSRF_COOKIE_SECURE = '__Host-csrf';
export const CSRF_COOKIE_PLAIN = 'csrf';

export function sessionCookieName(config: AppConfig): string {
  return config.cookieSecure ? SESSION_COOKIE_SECURE : SESSION_COOKIE_PLAIN;
}

export function csrfCookieName(config: AppConfig): string {
  return config.cookieSecure ? CSRF_COOKIE_SECURE : CSRF_COOKIE_PLAIN;
}

export function setSessionCookie(
  reply: FastifyReply,
  config: AppConfig,
  token: string,
  expiresAt: Date
): void {
  reply.setCookie(sessionCookieName(config), token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: config.cookieSecure,
    expires: expiresAt
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(sessionCookieName(config), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: config.cookieSecure
  });
}

export function setCsrfCookie(reply: FastifyReply, config: AppConfig, token: string): void {
  reply.setCookie(csrfCookieName(config), token, {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    secure: config.cookieSecure
  });
}

export function clearCsrfCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(csrfCookieName(config), {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    secure: config.cookieSecure
  });
}
