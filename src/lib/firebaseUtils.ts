import { auth } from './firebase';
import { safeErrorCode } from './safeError';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  errorCode: string;
  operationType: OperationType;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  // Log only an allow-listed machine code; never emit raw messages, UID, email, or document paths.
  const errInfo: FirestoreErrorInfo = {
    errorCode: safeErrorCode(error),
    operationType,
  };
  console.error('Firestore operation failed', JSON.stringify(errInfo));
  throw new Error(`Firestore ${operationType} failed`);
}
