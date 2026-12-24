import { useId, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import { sharedStyles } from "../components/styles";
import { DAILY_GOALS, GOAL_NAMES, type DailyGoal } from "../hooks/useDailyGoal";
import { LEVEL_FILTERS, type LevelFilter } from "../hooks/useLevelFilter";
import { useT } from "../i18n";

const styles = stylex.create({
  wrapChoice: {
    flexWrap: "wrap",
  },
  todayCard: {
    padding: "var(--spacing-5)",
  },
});

// The first-run welcome: level, then daily goal. Choices apply at once; Done or Skip on either step ends it.
export function WelcomeCard({
  levelFilter,
  chooseLevelFilter,
  dailyGoal,
  chooseGoal,
  onFinish,
}: {
  levelFilter: LevelFilter;
  chooseLevelFilter: (filter: LevelFilter) => void;
  dailyGoal: DailyGoal;
  chooseGoal: (goal: DailyGoal) => void;
  onFinish: () => void;
}) {
  const t = useT();
  const headingId = useId();
  const [step, setStep] = useState<1 | 2>(1);
  // Set by Next, so the step 2 question takes focus once as it mounts.
  const focusQuestion = useRef(false);
  return (
    <Card xstyle={[sharedStyles.sentence, styles.todayCard]}>
      <VStack as="section" gap={2} aria-labelledby={headingId}>
        <HStack gap={2} align="center" justify="between" xstyle={sharedStyles.shadowingControls}>
          <Heading level={2} id={headingId}>{t("Welcome to Road to English")}</Heading>
          <Text type="supporting">{t("Step {step} of {count}", { step, count: 2 })}</Text>
        </HStack>
        {step === 1 ? (
          <>
            <Text as="p">{t("What is your English level?")}</Text>
            <SegmentedControl
              label={t("English level")}
              xstyle={styles.wrapChoice}
              value={levelFilter}
              onChange={(filter) => chooseLevelFilter(filter as LevelFilter)}
            >
              {LEVEL_FILTERS.map((filter) => (
                <SegmentedControlItem key={filter} value={filter} label={filter === "All" ? t("Not sure") : filter} />
              ))}
            </SegmentedControl>
          </>
        ) : (
          <>
            <Text
              as="p"
              tabIndex={-1}
              ref={(question) => {
                if (question && focusQuestion.current) {
                  focusQuestion.current = false;
                  question.focus();
                }
              }}
            >
              {t("How much practice a day?")}
            </Text>
            <ToggleButtonGroup
              label={t("Daily goal")}
              xstyle={styles.wrapChoice}
              value={dailyGoal}
              onChange={(nextGoal) => {
                if (nextGoal) {
                  chooseGoal(nextGoal as DailyGoal);
                }
              }}
            >
              {DAILY_GOALS.map((value) => (
                <ToggleButton key={value} value={value} label={`${value} ${t(GOAL_NAMES[value])}`} />
              ))}
            </ToggleButtonGroup>
          </>
        )}
        <HStack gap={2} align="center">
          {step === 1 ? (
            <Button label={t("Next")} variant="primary" onClick={() => {
                focusQuestion.current = true;
                setStep(2);
              }}
            />
          ) : (
            <Button label={t("Done")} variant="primary" onClick={onFinish} />
          )}
          <Button label={t("Skip")} variant="secondary" onClick={onFinish} />
        </HStack>
      </VStack>
    </Card>
  );
}
