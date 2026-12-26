import { Role } from './role';
import { Schedule } from './schedule';
import { Task } from './task';
import { UnavailabilityPeriod } from './unavailability-period';

export class Account {
  id!: string;
  parentAccountId?: string | null;
  spouseAccountId?: string | null;
  title!: string;
  firstName!: string;
  lastName!: string;
  email!: string;
  phoneNumber!: string;
  role!: Role;
  schedules: Schedule[] = [];
  userFunctions: Task[] = [];
  unavailabilityPeriods: UnavailabilityPeriod[] = [];
  jwtToken?: string;
  dob!: string;
  availability!: boolean;
  password!: string;
  confirmPassword!: string;
  isVerified!: boolean;
  isDeleting!: boolean;
  highlighted!: boolean;
  acceptTerms!: boolean;
  scheduleGroup!: string;
}
