import { redirect } from '@sveltejs/kit';

/** The island had this address for a day (2026-12-29). It is the bird view of /fox now. */
export const load = () => redirect(307, '/fox?view=bird');
