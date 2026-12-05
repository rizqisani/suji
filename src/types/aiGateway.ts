export interface GatewayConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  visionModel?: string;
}
export interface GatewayProfile extends Omit<GatewayConfig, 'apiKey'> {
  id: string;
  name: string;
  keySuffix: string;
  updatedAt: string;
}
export interface GatewayProfiles {
  version: number;
  activeId: string | null;
  profiles: GatewayProfile[];
}
export interface GatewayVault {
  version: number;
  activeId: string | null;
  profiles: (GatewayConfig & { id: string; name: string; updatedAt: string })[];
}
