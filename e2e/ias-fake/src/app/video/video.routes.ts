/** Module-local route names: `IasRoute.Video` stays free for any later video route. */
export const VideoRoute = {
  SessionCreate: 'video_session_create',
  SessionUpdate: 'video_session_update',
  SessionDelete: 'video_session_delete',
  CallCreate: 'video_call_create',
  CallUpdate: 'video_call_update',
  Destinations: 'video_destinations',
  ServiceHours: 'video_service_hours',
} as const
