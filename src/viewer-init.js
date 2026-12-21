/**
 * Register the model handler with Nextcloud 36's viewer.
 *
 * An init script, added to every page on Nextcloud 36 and later: the viewer reads its
 * handlers when the first file is opened, and a handler registered by a later script would
 * never show up. Nextcloud 31-35 keep the Viewer app's handler, registered by main.js.
 */

import { registerHandler } from '@nextcloud/viewer/register'
import { threedviewerHandler } from './viewer/handler.js'

registerHandler(threedviewerHandler)
