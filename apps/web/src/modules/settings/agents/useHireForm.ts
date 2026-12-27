import { useState } from 'react';
import {
  briefOf,
  CUSTOM,
  FIRST_APPROVAL,
  FIRST_PRESET,
  FIRST_STYLE,
  type HirePreset,
  useHirePresets,
  usualDuties,
} from './hirePresets';

/** The hire form: a role with its usual duties, ready to hire. Each role keeps what was picked. */
export const useHireForm = () => {
  const { presets, styles, approvals } = useHirePresets();
  const [picked, setPicked] = useState(FIRST_PRESET);
  const preset = presets.find(({ key }) => key === picked) ?? CUSTOM;
  const [look, setLook] = useState(preset.look);
  const [name, setName] = useState(preset.name);
  const [dutiesOf, setDutiesOf] = useState<Partial<Record<string, string[]>>>({});
  const [style, setStyle] = useState(FIRST_STYLE);
  const [approval, setApproval] = useState(FIRST_APPROVAL);
  const [ownRule, setOwnRule] = useState('');
  const [job, setJob] = useState('');

  const custom = preset.key === CUSTOM.key;
  const duties = dutiesOf[preset.key] ?? usualDuties(preset);
  const rule = ownRule.trim();

  const pick = (next: HirePreset) => {
    setPicked(next.key);
    setLook(next.look);

    // Never over a name they gave.
    if (!name.trim() || name === preset.name) setName(next.name);
  };

  const toggleDuty = (key: string) =>
    setDutiesOf({
      ...dutiesOf,
      [preset.key]: duties.includes(key) ? duties.filter((each) => each !== key) : [...duties, key],
    });

  const brief = () => {
    if (custom) return job.trim();

    if (duties.length === 0 && !rule) return '';

    return briefOf(
      preset.goal,
      [
        ...preset.duties.filter(({ key }) => duties.includes(key)),
        ...styles.filter(({ key }) => key === style),
        ...approvals.filter(({ key }) => key === approval),
      ],
      rule,
    );
  };

  return {
    presets,
    preset,
    custom,
    pick,
    look,
    setLook,
    name,
    setName,
    duties,
    toggleDuty,
    styles,
    style,
    setStyle,
    approvals,
    approval,
    setApproval,
    ownRule,
    setOwnRule,
    job,
    setJob,
    /** What it is hired to do; blank while nothing is picked or written. */
    instructions: brief(),
  };
};
