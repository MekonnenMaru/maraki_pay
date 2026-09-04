import { User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      authType?: 'jwt' | 'apiKey';
      apiKeyId?: string;
    }
  }
}

export {};
