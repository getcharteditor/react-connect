import { useEffect, useRef } from 'react';

export type SuccessEvent = {
  code: string;
  state?: string;
};

export type ErrorEvent = {
  errorMessage: string;
};

export type ChartFlowType =
  | 'full'
  | 'personal'
  | 'business'
  | 'irs-8821'
  | 'irs-8821-personal'
  | 'irs-8821-business'
  | 'irs-8821-no-kyc'
  | 'irs-8821-no-kyc-personal'
  | 'irs-8821-no-kyc-business'
  | 'irs-online-account'
  | 'irs-online-account-business'
  | 'full-irs-online-account'
  | 'full-irs-online-account-business'
  | 'irs-online-verify-first'
  | 'irs-online-verify-first-business'
  | 'tax-prep'
  | 'all-countries';

export type ChartProviderType = 
  | 'turbotax'
  | 'hr'
  | 'irs'
  | 'taxact'
  | 'irs_tax_pro'
  | 'irs_business'
  | 'ssa'
  | 'proconnect'
  | 'chart-sandbox'
  | 'tax_slayer'
  | 'jackson'
  | 'free_tax_usa'
  | 'state_ca'
  | 'tr'
  | 'uk'
  | 'hmrc'
  | 'cra'
  | 'au'
  | 'ph'
  | 'sg'
  | 'rippling';

export type ConnectOptions = {
  clientId: string;
  state: string | null;
  metadata?: Record<string, unknown> | null;
  onSuccess: (e: SuccessEvent) => void;
  onError: (e: ErrorEvent) => void;
  onClose: () => void;
  zIndex: number;
  chartDevMode?: boolean;
  sessionSettingsId?: string;
  flow?: ChartFlowType;
  providers?: ChartProviderType[];
  overlay?: string;
};

type OpenFn = (overrides?: Partial<Pick<ConnectOptions, 'state'>>) => void;

const POST_MESSAGE_NAME = 'chart-auth-message' as const;

type ChartConnectAuthMessage = { name: typeof POST_MESSAGE_NAME } & (
  | {
      kind: 'closed';
    }
  | {
      kind: 'success';
      code: string;
      state?: string;
    }
  | {
      kind: 'error';
      error: string;
    }
);

interface ChartConnectPostMessage {
  data: ChartConnectAuthMessage & { state?: string };
  origin: string;
  source: MessageEventSource | null;
}

const BASE_CHART_CONNECT_URI = 'https://connect.trychart.com';
const DEFAULT_CHART_REDIRECT_URI = 'https://trychart.com';

const DEV_CHART_CONNECT_URI = 'http://localhost:3000';
const DEV_DEFAULT_CHART_REDIRECT_URI = 'http://localhost:4001';

const CHART_CONNECT_IFRAME_ID = 'chart-connect-iframe';
const CHART_AUTH_MESSAGE_NAME = 'chart-auth-message';

/** Random value sent as `state` when the integrator does not provide one */
const generateState = (): string => {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => `0${byte.toString(16)}`.slice(-2)).join('');
};

type ConnectSession = {
  /** The `state` sent to Chart Connect for this session */
  state: string;
  /** The `state` the integrator passed in, returned in `onSuccess` */
  integratorState?: string;
};

const constructAuthUrl = ({
  clientId,
  state,
  metadata,
  chartDevMode,
  sessionSettingsId,
  flow,
  providers,
  overlay,
}: Partial<ConnectOptions>) => {
  const canUseChartDevMode = chartDevMode && window.location.hostname === 'localhost';

  const authUrl = new URL(`${canUseChartDevMode ? DEV_CHART_CONNECT_URI : BASE_CHART_CONNECT_URI}`);
  if (clientId) authUrl.searchParams.append('client_id', clientId);
  authUrl.searchParams.append('app_type', 'spa');
  authUrl.searchParams.append(
    'redirect_uri',
    canUseChartDevMode ? DEV_DEFAULT_CHART_REDIRECT_URI : DEFAULT_CHART_REDIRECT_URI
  );
  /** The host URL of the SDK. This is used to store the referrer for postMessage purposes */
  authUrl.searchParams.append('sdk_host_url', window.location.origin);
  if (state) authUrl.searchParams.append('state', state);
  if (metadata) {
    try {
      const metadataString = JSON.stringify(metadata);
      console.debug('[Chart Connect] Serializing metadata:', metadata, '→', metadataString);
      authUrl.searchParams.append('metadata', metadataString);
    } catch (error) {
      console.error('[Chart Connect] Failed to serialize metadata:', error);
    }
  }
  // replace with actual SDK version by rollup
  authUrl.searchParams.append('sdk_version', 'react-SDK_VERSION');
  if (sessionSettingsId) authUrl.searchParams.append('session_settings_id', sessionSettingsId);
  if (flow) authUrl.searchParams.append('flow', flow);
  if (providers) authUrl.searchParams.append('providers', providers.join(','));
  if (overlay) authUrl.searchParams.append('overlay', overlay);
  return authUrl.href;
};

const noop = () => {
  // intentionally empty
};

const DEFAULT_OPTIONS: Omit<ConnectOptions, 'clientId'> = {
  onSuccess: noop,
  onError: noop,
  onClose: noop,
  state: null,
  metadata: null,
  zIndex: 999,
  chartDevMode: false,
};

let isUseChartConnectInitialized = false;

export const useChartConnect = (options: Partial<ConnectOptions>): { open: OpenFn } => {
  if (!options.clientId) throw new Error('must specify clientId in options for useChartConnect');
  const isHookMounted = useRef(false);
  const sessionRef = useRef<ConnectSession | null>(null);

  useEffect(() => {
    if (!isHookMounted.current) {
      if (isUseChartConnectInitialized) {
        console.error(
          'One useChartConnect hook has already been registered. Please ensure to only call useChartConnect once to avoid your event callbacks getting called more than once. You can pass in override options to the open function if you so require.'
        );
      } else {
        isUseChartConnectInitialized = true;
      }

      isHookMounted.current = true;
    }
  }, []);

  const combinedOptions: ConnectOptions = {
    clientId: '',
    ...DEFAULT_OPTIONS,
    ...options,
  };

  const open: OpenFn = (overrides) => {
    const openOptions: ConnectOptions = {
      ...combinedOptions,
      ...overrides,
    };

    if (!document.getElementById(CHART_CONNECT_IFRAME_ID)) {
      const state = openOptions.state || generateState();
      sessionRef.current = { state, integratorState: openOptions.state || undefined };

      const iframe = document.createElement('iframe');
      iframe.src = constructAuthUrl({ ...openOptions, state });
      iframe.frameBorder = '0'; // Probably not needed as style.border = none does the job.
      iframe.id = CHART_CONNECT_IFRAME_ID;
      iframe.style.position = 'fixed';
      iframe.style.zIndex = openOptions.zIndex.toString();
      iframe.style.height = '100%';
      iframe.style.width = '100%';
      iframe.style.top = '0';
      iframe.style.backgroundColor = 'transparent';
      iframe.style.border = 'none';
      iframe.setAttribute('allowtransparency', 'true');
      iframe.allow = 'camera';
      document.body.prepend(iframe);
      document.body.style.overflow = 'hidden';
    }
  };

  const close = () => {
    sessionRef.current = null;
    const frameToRemove = document.getElementById(CHART_CONNECT_IFRAME_ID);
    if (frameToRemove) {
      frameToRemove.parentNode?.removeChild(frameToRemove);
      document.body.style.overflow = 'inherit';
    }
  };

  useEffect(() => {
    function handleChartAuth(event: ChartConnectPostMessage) {
      console.log('handleChartAuth', event);
      const canUseChartDevMode =
        combinedOptions.chartDevMode && window.location.hostname === 'localhost';

      const CONNECT_URI = canUseChartDevMode ? DEV_CHART_CONNECT_URI : BASE_CHART_CONNECT_URI;

      if (!event.data) return;
      if (event.data.name !== CHART_AUTH_MESSAGE_NAME) return;
      if (event.origin !== CONNECT_URI) return;

      // Only accept messages from the Chart Connect iframe of the open session
      const session = sessionRef.current;
      if (!session) return;
      const iframe = document.getElementById(CHART_CONNECT_IFRAME_ID) as HTMLIFrameElement | null;
      if (!iframe || event.source !== iframe.contentWindow) return;
      // Chart Connect echoes `state` back. Messages without it are still accepted
      // for compatibility; a mismatching `state` is always rejected.
      if (event.data.state !== undefined && event.data.state !== session.state) return;

      close();

      switch (event.data.kind) {
        case 'closed':
          console.log('chart-react closed');
          combinedOptions.onClose();
          break;
        case 'error':
          console.log('chart-react error');
          combinedOptions.onError({ errorMessage: event.data.error });
          break;
        case 'success':
          console.log('chart-react success');
          combinedOptions.onSuccess({
            code: event.data.code,
            state: session.integratorState,
          });
          break;
        default: {
          // This case should never happen, if it does it should be reported to us
          console.log('chart-react default');
          combinedOptions.onError({
            errorMessage: `Report to developers@trychart.com: unable to handle window.postMessage for:  ${JSON.stringify(
              event.data
            )}`,
          });
        }
      }
    }

    window.addEventListener('message', handleChartAuth);
    return () => {
      window.removeEventListener('message', handleChartAuth);
      isUseChartConnectInitialized = false;
    };
  }, [combinedOptions.onClose, combinedOptions.onError, combinedOptions.onSuccess]);

  return {
    open,
  };
};
