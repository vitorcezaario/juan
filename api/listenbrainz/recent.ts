import { fetchLatestListenBrainzTrack } from '../../server/listenbrainz.ts';

interface ServerlessRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse,
) {
  if (req.method && req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawUser = req.query?.user;
  const requestedUsername = Array.isArray(rawUser) ? rawUser[0] : rawUser;
  const result = await fetchLatestListenBrainzTrack(requestedUsername);

  res.setHeader(
    'Cache-Control',
    result.status === 200 && result.body.configured
      ? 'public, s-maxage=25, stale-while-revalidate=60'
      : 'no-store',
  );
  res.status(result.status).json(result.body);
}
