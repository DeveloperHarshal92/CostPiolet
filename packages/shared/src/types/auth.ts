import { z } from 'zod';
import {
  AuthProviderSchema,
  AuthResponseSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  LoginRequestSchema,
  MessageResponseSchema,
  PublicUserSchema,
  RefreshResponseSchema,
  SignupRequestSchema,
  UpdateProfileRequestSchema,
  UserProfileResponseSchema,
} from '../schemas/auth.js';

export type AuthProvider = z.infer<typeof AuthProviderSchema>;
export type SignupRequest = z.infer<typeof SignupRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;
export type PublicUser = z.infer<typeof PublicUserSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;
export type UserProfileResponse = z.infer<typeof UserProfileResponseSchema>;
export type MessageResponse = z.infer<typeof MessageResponseSchema>;
