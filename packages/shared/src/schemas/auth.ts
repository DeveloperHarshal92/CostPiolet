import { z } from 'zod';

const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).length;

export const PasswordSchema = z
  .string({ required_error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .refine(
    (value) => utf8ByteLength(value) <= 72,
    'Password must not exceed 72 UTF-8 bytes.'
  );

export const LoginPasswordSchema = z
  .string({ required_error: 'Password is required.' })
  .min(1, 'Password is required.')
  .refine(
    (value) => utf8ByteLength(value) <= 72,
    'Password must not exceed 72 UTF-8 bytes.'
  );

export const SignupRequestSchema = z.object({
  name: z
    .string({ required_error: 'Name is required.' })
    .trim()
    .min(1, 'Name is required.')
    .max(100, 'Name must be at most 100 characters.'),
  email: z
    .string({ required_error: 'Email is required.' })
    .trim()
    .email('Please provide a valid email address.')
    .max(254, 'Email is too long.'),
  password: PasswordSchema,
});

export const LoginRequestSchema = z.object({
  email: z
    .string({ required_error: 'Email is required.' })
    .trim()
    .email('Please provide a valid email address.')
    .max(254, 'Email is too long.'),
  password: LoginPasswordSchema,
});

// Approved Owner Decision 1: PATCH /api/v1/users/me supports `name` only.
export const UpdateProfileRequestSchema = z.object({
  name: z
    .string({ required_error: 'Name is required.' })
    .trim()
    .min(1, 'Name is required.')
    .max(100, 'Name must be at most 100 characters.'),
});

export const ChangePasswordRequestSchema = z.object({
  current_password: LoginPasswordSchema,
  new_password: PasswordSchema,
});

// Approved Owner Decision 3: Confirmation "DELETE" + password for email users (or OAuth reauth for Google).
export const DeleteAccountRequestSchema = z.object({
  confirmation: z.literal('DELETE', {
    errorMap: () => ({ message: 'Must provide confirmation: "DELETE".' }),
  }),
  password: LoginPasswordSchema.optional(),
});

export const AuthProviderSchema = z.enum(['email', 'google']);

export const PublicUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  avatar_url: z.string().nullable(),
  auth_provider: AuthProviderSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

export const AuthResponseSchema = z.object({
  data: z.object({
    user: PublicUserSchema,
    access_token: z.string(),
  }),
  meta: z.null(),
});

export const RefreshResponseSchema = z.object({
  data: z.object({
    access_token: z.string(),
  }),
  meta: z.null(),
});

export const UserProfileResponseSchema = z.object({
  data: PublicUserSchema,
  meta: z.null(),
});

export const MessageResponseSchema = z.object({
  data: z.object({
    message: z.string(),
  }),
  meta: z.null(),
});
