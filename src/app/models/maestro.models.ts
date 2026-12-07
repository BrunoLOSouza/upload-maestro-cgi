export interface UnidadeConfig {
  id: string;
  label: string;
  arquivos: string[];
}

export interface AppConfig {
  unidades: UnidadeConfig[];
  campos_fixos: {
    EMPRESA: string;
    EXECUTOR: string;
    CATEGORIA: string;
    PRIORIDADE: string;
    DISCIPLINA: string;
    GRUPO_SERVICO: string;
    SERVICO: string;
  };
}

export interface SupervisorUnidade {
  unidade: string;
  setor: string;
}

export interface Supervisor {
  responsavel: string;
  unidades: SupervisorUnidade[];
  setor_ondemand?: string;
}

export interface ServicoDef {
  label: string;
  responsible_column?: string;
}

export interface Aviso {
  texto?: string;
  text?: string;
  data?: string;
  date?: string;
}

export interface ColunasConfig {
  fixed_cols: string[];
}

export interface SlaChave {
  available_before?: string;
  source_manual_input?: boolean;
  sla_upload: number;
  sla_contratual: number;
  manual_input?: boolean;
  observation?: string;
}

export interface SlaConfig {
  chaves: Record<string, SlaChave>;
}

export interface Rota {
  responsavel?: string | null;
  responsavel_origem?: string;
  /** Setor informado na consulta para esta unidade/base (grafia oficial da BASE). */
  setor?: string;
  base_atend: string;
  base_dest?: string;
  classificacao: string;
  _destino_tipo?: string;
}

export interface Subtipo {
  classificacao: string;
  label: string;
}

export interface CiaData {
  rotas: Rota[];
  destino_tipo?: string;
  subtipos?: Subtipo[];
}

export interface MalhaRegistro {
  unidade: string;
  base_atend: string;
  base_dest: string;
  tipo_atend: string;
  data: string;
  hora: string;
  servico: string;
}

export interface MalhaHistorica {
  registros: MalhaRegistro[];
}

export interface SlaResult {
  manual_input?: boolean;
  observation?: string;
  sla_upload: number;
  sla_contratual: number;
  origem: 'manual' | 'programado' | 'ausente';
  legend: string;
}

export interface SelectedService {
  extra?: boolean;
  manualInput?: boolean;
  manualMinutes?: number | null;
  manualNote?: string;
  label: string;
  apac: string;
  slaUpload: number;
  slaContratual: number;
  legend: string;
  locked?: boolean;
}

export interface ServiceDuplicateDetail {
  reportMatches?: MonthlyMatch[];
  external: boolean;
  sessionWith: Array<{ idx: number; titulo: string }>;
}

export interface MonthlyRecord {
  os: string;
  unidade: string;
  base: string;
  voo: string;
  destino: string;
  atendimento: string;
  posto: string;
  status: string;
  primaryStart: number;
  primaryEnd: number;
  alternateStart: number | null;
  alternateEnd: number | null;
  actualStart: number | null;
  actualEnd: number | null;
  adjustedStart: number | null;
  adjustedEnd: number | null;
  warnings: string[];
}

export interface MonthlyMatch {
  record: MonthlyRecord;
  level: 'programacao' | 'possivel' | 'cancelada';
  reason: string;
}

export interface MonthlyReport {
  filename: string;
  importedAt: string;
  records: MonthlyRecord[];
  ignoredGroups: number;
  rejected: string[];
  warnings: string[];
  from: number;
  to: number;
  index: Map<string, MonthlyRecord[]>;
}

export interface RowDuplicateInfo {
  hasAny: boolean;
  services: Record<string, ServiceDuplicateDetail>;
}

export interface FlightRow {
  EMPRESA: string;
  'UNIDADE DE GESTÃO': string;
  EXECUTOR: string;
  'SETOR RESPONSÁVEL': string;
  RESPONSÁVEL: string;
  'CATEGORIA ': string;
  PRIORIDADE: string;
  TÍTULO: string;
  DESCRIÇÃO: string;
  DISCIPLINA: string;
  'GRUPO DE SERVIÇO': string;
  SERVIÇO: string;
  SITE: string;
  'SLA DATA': string;
  'SLA HORA': string;
  _dataISO: string;
  _horaISO: string;
  _unidadeKey: string;
  _baseAtend: string;
  _baseDest: string;
  _classif: string;
  _ciaId: string;
  [key: string]: any;
}

export interface GitHubCredentials {
  user: string;
  repo: string;
  token: string;
}

export interface ServiceReview {
  additional: string[];
  missing: string[];
  signature: string;
}
