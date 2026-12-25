import type { Floor } from './floor'
import { codeReview } from './codeReview'
import { devKit } from './devKit'
import { fd3 } from './fd3'
import { prProof } from './prProof'
import { tester } from './tester'

/** One floor per core plugin, in the order he reaches them. */
export const floors: Floor[] = [fd3, codeReview, tester, prProof, devKit]
