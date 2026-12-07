import { defineShoot } from "@camera/shoot"
import { docsShots } from "@projects/outer/stage/outer"
import { shootLandings, shootLaunch } from "@projects/outer/stage/takes"

export default defineShoot({
  takes: { launch: shootLaunch, landing: shootLandings },
  publish: docsShots,
})
