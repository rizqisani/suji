export interface AccountIdentity {
  user: { id: string; username: string; displayName: string; platformAdmin: boolean };
  workspace: { id: string; name: string; role: string };
}
export interface AccountSummary {
  googleEmail?:string;
  id: string; username: string; displayName: string; active: boolean; platformAdmin: boolean; workspaceName: string;
}
