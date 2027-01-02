import { Award, BookOpen, Brain, CheckCheck, Crown, Flame, Gamepad2, Gem, GraduationCap, Hand, Heart,
  LockKeyhole, Medal as MedalIcon, Pin, Puzzle, Rocket, Sparkles, Sprout, Star, Target, Trophy, Zap } from 'lucide-react';

const icons: Record<string, typeof Award> = {
  learned_5: Sprout, learned_20: BookOpen, learned_50: GraduationCap, learned_100: Brain, path_1: Crown,
  correct_signs_1: Hand, correct_signs_10: Sparkles, correct_signs_25: Star, correct_signs_50: MedalIcon,
  correct_signs_100: Gem, combo_10: Target, rounds_1: Gamepad2, match_50: Puzzle, blast_100: Zap,
  perfect_5: Trophy, correct_500: Brain, days_3: Flame, days_7: Star, days_14: Rocket, days_30: Award,
  days_100: Heart, mastered_1: CheckCheck,
};

export const tiers = { bronze: 'Đồng', silver: 'Bạc', gold: 'Vàng', diamond: 'Kim cương' };
export type MedalInfo = { code: string; name: string; tier: keyof typeof tiers };

export function Medal({ badge, locked, pinned }: { badge: MedalInfo; locked?: boolean; pinned?: boolean }) {
  const Symbol = locked && badge.code === 'mastered_1' ? LockKeyhole : icons[badge.code] ?? Award;
  return <span className={`medal medal--${badge.tier}${locked ? ' medal--locked' : ''}`} aria-hidden="true">
    <span className="medal-disc"><Symbol strokeWidth={1.9} /></span>
    {pinned ? <span className="medal-mark"><Pin size={12} /></span>
      : locked && <span className="medal-mark"><LockKeyhole size={12} /></span>}
  </span>;
}
