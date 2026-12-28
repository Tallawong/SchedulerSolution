import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, map, tap } from 'rxjs';

import { Account, Role } from '../../entities';
import { RegisterRequest } from '../../dto/requests/register-request';
import { ForgotPasswordRequest } from '../../dto/requests/forgot-password-request';
import { ResetPasswordRequest } from '../../dto/requests/reset-password-request';
import { MfaResponse } from '../../dto/responses/mfa-response';
import { isAuthenticateResponse, isMfaResponse } from '../../core/helpers/auth-response';
import { parseJwtPayload } from '../../core/helpers/jwt.utils';
import { AgentTaskConfig } from '../../entities/agenttaskconfig';
import { Schedule } from '../../entities/schedule';
import { ScheduleDateTimes } from '../../entities/scheduledatetimes';
import { SchedulePoolElement } from '../../entities/schedulepoolelement';
import { SchedulePoolElements } from '../../entities/schedulepoolelements';
import { Task } from '../../entities/task';
import { DateFunctionTeams } from '../../entities/teams';
import { TimeSlotsTasksDTO } from '../../entities/timeslotstasksDTO';
import { AccountsService } from '../../shared/openapi-api-client/api/accounts.service';
import { AuthenticateResponse } from '../../shared/openapi-api-client/model/authenticateResponse';
import { AccountRequest } from '../../shared/openapi-api-client/model/accountRequest';
import { CreateRequest } from '../../shared/openapi-api-client/model/createRequest';
import { accountApiOptions } from './account-api.interceptor';
import { VerifyEmailRequest } from '../../dto/requests/verify-email-request';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class AccountService {
  private accountSubject: BehaviorSubject<Account | null>;
  public account: Observable<Account | null>;
  private api = inject(AccountsService);
  private http = inject(HttpClient);
  private router = inject(Router);

  constructor() {
    this.accountSubject = new BehaviorSubject<Account | null>(null);
    this.account = this.accountSubject.asObservable();
  }

  public get accountValue(): Account | null {
    return this.accountSubject.value;
  }

  login(
    email: string,
    password: string,
    dob: string,
  ): Observable<MfaResponse | AuthenticateResponse> {
    return this.asLegacyResponse<MfaResponse | AuthenticateResponse>(
      this.api.accountsAuthenticatePost(
        { email, password, dob },
        'body',
        false,
        accountApiOptions({ withCredentials: true }),
      ),
    ).pipe(tap(response => this.setAuthenticatedAccount(response)));
  }

  verifyMfa(email: string, dob: string, mfaCode: string): Observable<AuthenticateResponse> {
    return this.asLegacyResponse<AuthenticateResponse>(
      this.api.verifyMfa(
        { email, dob, mfaCode },
        'body',
        false,
        accountApiOptions({ withCredentials: true }),
      ),
    ).pipe(tap(response => this.setAuthenticatedAccount(response)));
  }

  logout() {
    this.api
      .accountsRevokeTokenPost({}, 'body', false, accountApiOptions({ withCredentials: true }))
      .subscribe({
        error: err => {
          // Ignore 401 errors (including expired JWT or stale refresh cookie)
          if (err.status !== 401) {
            console.error('Revoke token error', err);
          }
        },
      });
    this.clearSession();
  }

  private clearSession(): void {
    this.stopRefreshTokenTimer();
    this.accountSubject.next(null);
    this.router.navigate(['/account/login']);
  }

  refreshToken() {
    return this.asLegacyResponse<Account>(
      this.api.accountsRefreshTokenPost(
        'body',
        false,
        accountApiOptions({ withCredentials: true }),
      ),
    ).pipe(
      map(account => {
        this.accountSubject.next(account);
        this.startRefreshTokenTimer();
        return account;
      }),
    );
  }

  register(account: RegisterRequest) {
    // Preserve additional registration fields and their wire-format strings.
    return this.api.accountsRegisterPost({
      ...account,
      title: account.title ?? null,
    });
  }

  verifyEmail(req: VerifyEmailRequest /*token: string, dob: string*/) {
    return this.api.accountsVerifyPost(req);
  }

  forgotPassword(request: ForgotPasswordRequest) {
    return this.api.accountsForgotPasswordPost({ ...request, dob: request.dob ?? null });
  }

  validateResetToken(token: string, dob: string) {
    return this.api.accountsValidateResetTokenPost({ token, dob });
  }

  resetPassword(request: ResetPasswordRequest) {
    return this.api.accountsResetPasswordPost(request);
  }

  getAll() {
    return this.asLegacyResponse<Account[]>(this.api.accountsGet());
  }

  getById(id: string) {
    return this.asLegacyResponse<Account>(this.api.accountsIdGet(id));
  }

  getAllDates() {
    return this.asLegacyResponse<ScheduleDateTimes>(this.api.accountsAllDatesGet());
  }
  getTeamsByFunctionForDate(dateStr: string) {
    return this.asLegacyResponse<DateFunctionTeams>(this.api.accountsTeamsForDateDateGet(dateStr));
  }

  generateSchedules() {
    return this.api.accountsGenerateSchedulesPost();
  }

  getTimeSlotsTasks() {
    return this.asLegacyResponse<TimeSlotsTasksDTO[]>(this.api.accountsTimeslotsTasksGet());
  }
  setTimeSlotsTasks(tasks: TimeSlotsTasksDTO) {
    return this.asLegacyResponse<TimeSlotsTasksDTO[]>(this.api.accountsTimeslotsTasksPut(tasks));
  }
  generateWeekendTimeSlots(year: number): Observable<TimeSlotsTasksDTO[]> {
    return this.http.post<TimeSlotsTasksDTO[]>(`${environment.apiUrl}/Accounts/timeslots-tasks/weekends/${year}`, null);
  }
  deleteTimeSlotsTasks(tasks: TimeSlotsTasksDTO) {
    return this.api.accountsTimeslotsTasksPost(tasks);
  }
  deleteAllTimeSlots(): Observable<void> {
    return this.http.delete<void>(`${environment.apiUrl}/Accounts/timeslots-tasks`);
  }

  downloadSchedulesFile() {
    return this.asLegacyResponse<Blob>(
      this.api.accountsDownloadSchedulesFileGet(
        'body',
        false,
        accountApiOptions({ responseType: 'blob' }),
      ),
    );
  }
  getAvailablePoolElementsForAccount(id: string) {
    return this.asLegacyResponse<SchedulePoolElements>(
      this.api.accountsAvailablePoolElementsForAccountIdGet(id),
    );
  }
  GetAllAvailablePoolElements() {
    return this.asLegacyResponse<SchedulePoolElements>(
      this.api.accountsAllAvailablePoolElementsGet(),
    );
  }
  addSchedule(id: string, schedule: Schedule) {
    return this.asLegacyResponse<Account>(this.api.accountsAddScheduleIdPut(id, schedule));
  }
  updateSchedule(id: string, schedule: Schedule) {
    return this.asLegacyResponse<Account>(this.api.accountsUpdateScheduleIdPost(id, schedule)).pipe(
      map(account => {
        // update the current account if it was updated
        if (account.id === this.accountValue?.id) {
          // publish updated account to subscribers
          account = { ...this.accountValue, ...account };
          this.accountSubject.next(account);
        }
        return account;
      }),
    );
  }

  deleteSchedule(id: string, schedule: Schedule) {
    return this.asLegacyResponse<Account>(this.api.accountsDeleteScheduleIdPost(id, schedule));
  }

  deleteSchedules4Date(date: string) {
    return this.api.accountsDeleteSchedules4DateDateStrDelete(date);
  }

  getSchedules4Date(dateStr: string) {
    return this.asLegacyResponse<Account[]>(this.api.accountsGetScheduleDateStrGet(dateStr));
  }

  addFunction(id: string, userTask: Task) {
    return this.asLegacyResponse<Account>(this.api.accountsAddFunctionIdPut(id, userTask));
  }

  testAddFunction(id: string, userTask: Task) {
    return this.asLegacyResponse<Account[]>(this.api.accountsTestAddFunctionIdPut(id, userTask));
  }

  deleteFunction(id: string, userTask: Task) {
    return this.asLegacyResponse<Account>(this.api.accountsDeleteFunctionIdPost(id, userTask));
  }

  deletePoolElement(id: string, email: string, userFunction: string) {
    return this.asLegacyResponse<SchedulePoolElement>(
      this.api.accountsRemovePoolElementIdEmailUserFunctionPost(id, email, userFunction),
    );
  }

  moveSchedule2Pool(id: string, schedule: Schedule) {
    return this.asLegacyResponse<Account>(this.api.accountsMoveScheduleToPoolIdPost(id, schedule));
  }

  getScheduleFromPool(id: string, schedule: Schedule) {
    return this.asLegacyResponse<Account>(this.api.accountsGetScheduleFromPoolIdPost(id, schedule));
  }

  create(
    params: CreateRequest & { parentAccountId?: string | null; spouseAccountId?: string | null },
  ) {
    return this.api.accountsPost(params);
  }

  update(id: string, params: Partial<Account>) {
    const { userFunctions, ...account } = params;
    const spouseAccountId = params.spouseAccountId;
    const spouseWasUpdated = spouseAccountId !== undefined;
    const request: AccountRequest = {
      ...account,
      dob: params.dob ?? null,
      userFunctions: userFunctions?.map(task => ({
        userFunction: {
          userFunction: task.userFunction,
          preferredTime: task.preferredTime,
          group: task.group,
          isGroup: task.isGroup,
        },
      })),
    };
    return this.asLegacyResponse<Account>(this.api.accountsIdPut(id, request)).pipe(
      map(response => {
        const updated = spouseWasUpdated ? { ...response, spouseAccountId } : response;
        // update the current account if it was updated
        if (updated.id === this.accountValue?.id) {
          // publish updated account to subscribers
          const current = { ...this.accountValue, ...updated };
          this.accountSubject.next(current);
          return current;
        }
        return updated;
      }),
    );
  }
  delete(id: string) {
    return this.api.accountsIdDelete(id).pipe(
      tap(() => {
        // auto logout if the logged in account was deleted
        if (id === this.accountValue?.id) this.logout();
      }),
    );
  }

  uploadAccountsFile(formData: FormData) {
    return this.asLegacyResponse<HttpEvent<Account[]>>(
      this.api.accountsUploadAccountsPost('events', true, accountApiOptions({ formData })),
    );
  }
  uploadTimeSlotsFile(formData: FormData) {
    return this.asLegacyResponse<HttpEvent<Account[]>>(
      this.api.accountsUploadTimeslotsPost('events', true, accountApiOptions({ formData })),
    );
  }
  deleteAllUserAccounts() {
    return this.asLegacyResponse<Account[]>(
      this.api.accountsDeleteAllUserAccountsDelete('body', false, accountApiOptions({ withCredentials: true })),
    );
  }
  getAutoEmail(): Observable<boolean> {
    return this.api.accountsAutoEmailGet();
  }
  setAutoEmail(autoEmail: boolean) {
    return this.api.accountsAutoEmailPut(autoEmail.valueOf());
  }

  getAllAgentTaskConfigs() {
    return this.asLegacyResponse<AgentTaskConfig[]>(this.api.accountsGetAllAgentTaskConfigsGet());
  }
  updateAgentTaskConfig(id: string, config: AgentTaskConfig) {
    return this.asLegacyResponse<AgentTaskConfig[]>(
      this.api.accountsCreateAgentTaskConfigIdPut(id, config),
    );
  }
  deleteAgentTaskConfig(id: string) {
    return this.api.accountsDeleteAgentTaskConfigIdDelete(id);
  }

  isAdmin(): boolean {
    return this.accountValue?.role === Role.Admin;
  }
  // helper methods

  /**
   * Preserve the existing UI-facing types without modifying wire data. These models
   * include UI-only fields and stricter nullability than the generated DTOs.
   * Like the previous HttpClient<T> calls, this is a type assertion, not validation.
   */
  private asLegacyResponse<T>(response: Observable<unknown>): Observable<T> {
    return response as Observable<T>;
  }

  private setAuthenticatedAccount(response: unknown): void {
    if (!isAuthenticateResponse(response) || !response.jwtToken?.trim()) return;
    if (isMfaResponse(response) && response.mfaRequired) return;

    this.accountSubject.next(response as Account);
    this.stopRefreshTokenTimer();
    this.startRefreshTokenTimer();
  }

  private refreshTokenTimeout: ReturnType<typeof setTimeout> | undefined;

  private startRefreshTokenTimer() {
    const payload = parseJwtPayload(this.accountValue?.jwtToken ?? '');
    if (!payload?.exp) return;

    // set a timeout to refresh the token a minute before it expires
    const expires = new Date(payload.exp * 1000);
    const timeout = expires.getTime() - Date.now() - 60 * 1000;
    this.refreshTokenTimeout = setTimeout(() => this.refreshToken().subscribe(), timeout);
  }

  // private string hmacSha256(string data, string secret) {
  //     try {

  //         byte[] hash = secret.getBytes(StandardCharsets.UTF_8);
  //         Mac sha256Hmac = Mac.getInstance("HmacSHA256");
  //         SecretKeySpec secretKey = new SecretKeySpec(hash, "HmacSHA256");
  //         sha256Hmac.init(secretKey);

  //         byte[] signedBytes = sha256Hmac.doFinal(data.getBytes(StandardCharsets.UTF_8));
  //         return encode(signedBytes);
  //     } catch (NoSuchAlgorithmException | InvalidKeyException ex) {
  //         Logger.getLogger(JWebToken.class.getName()).log(Level.SEVERE, ex.getMessage(), ex);
  //         return null;
  //     }
  // }
  private stopRefreshTokenTimer() {
    clearTimeout(this.refreshTokenTimeout);
  }
}
