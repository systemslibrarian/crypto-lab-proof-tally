import './style.css'
import { createIcons, FileWarning, Info, Play, Repeat2, Ruler, ShieldCheck, Sigma, Split, Square, StepForward, Users } from 'lucide'
import { mountTallyChallenge } from './student-challenge'
import { initializeApp } from './ui/app'

initializeApp()
mountTallyChallenge(document.querySelector<HTMLElement>('#challenge')!)
createIcons({ icons: { FileWarning, Info, Play, Repeat2, Ruler, ShieldCheck, Sigma, Split, Square, StepForward, Users } })