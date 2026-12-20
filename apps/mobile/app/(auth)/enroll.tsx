import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Device from 'expo-device';
import { CONSENT_VERSION, ENROLLMENT_CODE_LENGTH } from '@presence/shared';
import { getAppVersion } from '../../src/api/client';
import { mobileApi, type EnrollRedeemResponse } from '../../src/api/endpoints';
import { ensureBlePermissions, openSettingsDeepLink } from '../../src/ble/permissions';
import { getBatteryHintGuide, openBatterySettings } from '../../src/platform/batteryHints';
import { requestNotificationPermission } from '../../src/platform/notifications';
import { setBatteryHintsSeen, setDeviceToken } from '../../src/storage/secure';
import { useAuthStore, useDeviceHealthStore } from '../../src/state/stores';
import {
  Banner,
  GlassButton,
  GlassCard,
  GlassInput,
  ScreenShell,
} from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

type Step = 'code' | 'confirm' | 'consent' | 'ble' | 'notifications' | 'battery';

export default function EnrollScreen() {
  const router = useRouter();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const setTraineeToken = useAuthStore((s) => s.setTraineeToken);
  const setPermissions = useDeviceHealthStore((s) => s.setPermissions);
  const setNotificationsEnabled = useDeviceHealthStore((s) => s.setNotificationsEnabled);
  const setBatterySeen = useDeviceHealthStore((s) => s.setBatteryHintsSeen);

  const [step, setStep] = useState<Step>('code');
  const [code, setCode] = useState('');
  const [redeemed, setRedeemed] = useState<EnrollRedeemResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);

  const handleRedeem = async () => {
    setError(null);
    const cleaned = code.replace(/[\s-]/g, '').toUpperCase();
    if (cleaned.length !== ENROLLMENT_CODE_LENGTH) {
      setError(`Enter all ${ENROLLMENT_CODE_LENGTH} characters from your enrollment sheet.`);
      return;
    }
    setLoading(true);
    try {
      const platform = Platform.OS === 'ios' ? 'ios' : 'android';
      const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : undefined;
      const res = await mobileApi.redeemEnrollmentCode({
        code: cleaned,
        device: {
          platform,
          osVersion: String(Platform.Version),
          ...(apiLevel !== undefined ? { apiLevel } : {}),
          appVersion: getAppVersion(),
          ...(Device.modelName ? { modelLabel: Device.modelName } : {}),
        },
      });
      await setDeviceToken(res.deviceToken);
      setRedeemed(res);
      setStep('confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not redeem enrollment code.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelIdentity = async () => {
    setLoading(true);
    try {
      await mobileApi.leaveProgramme();
    } catch {
      // ignore if already unbound
    }
    await setDeviceToken(null);
    setRedeemed(null);
    setCode('');
    setStep('code');
    setLoading(false);
  };

  const handleAcceptConsent = async () => {
    setError(null);
    setLoading(true);
    try {
      await mobileApi.acceptConsent(CONSENT_VERSION);
      setStep('ble');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record consent.');
    } finally {
      setLoading(false);
    }
  };

  const handleBlePermission = async () => {
    setError(null);
    const res = await ensureBlePermissions('trainee');
    setPermissions(res.status);
    setNeedsSettings(res.needsSettingsRedirect);
    if (res.status === 'granted') {
      setStep('notifications');
    } else {
      setError(
        'Bluetooth scanning permission is required during sessions so Presence can count you.',
      );
    }
  };

  const handleNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotificationsEnabled(granted);
    if (Platform.OS === 'android') {
      setStep('battery');
    } else {
      if (redeemed) setTraineeToken(redeemed.deviceToken);
      router.replace('/(trainee)/home');
    }
  };

  const handleFinish = async () => {
    await setBatteryHintsSeen(true);
    setBatterySeen(true);
    if (redeemed) setTraineeToken(redeemed.deviceToken);
    router.replace('/(trainee)/home');
  };

  const guide = getBatteryHintGuide();

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Trainee setup</Text>
      {error ? <Banner text={error} /> : null}

      {step === 'code' ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            1. Enter enrollment code
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14 }}>
            Paste or type the 8-character code given by your trainer.
          </Text>
          <GlassInput
            label="Enrollment code"
            value={code}
            onChangeText={(t) => {
              setCode(t.toUpperCase());
            }}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            placeholder="ABCD-EFGH"
          />
          <GlassButton
            label="Continue"
            variant="primary"
            loading={loading}
            onPress={() => void handleRedeem()}
          />
        </GlassCard>
      ) : null}

      {step === 'confirm' && redeemed ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            2. Confirm your identity
          </Text>
          <Text style={{ color: tokens.text, fontSize: 16, lineHeight: 24 }}>
            You are {redeemed.trainee.name} ({redeemed.trainee.externalId}) in{' '}
            {redeemed.cohort.name}, correct?
          </Text>
          <GlassButton
            label="Yes, that is me"
            variant="primary"
            onPress={() => {
              setStep('consent');
            }}
          />
          <GlassButton
            label="No, use a different code"
            loading={loading}
            onPress={() => void handleCancelIdentity()}
          />
        </GlassCard>
      ) : null}

      {step === 'consent' ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            3. Privacy & consent ({CONSENT_VERSION})
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 21 }}>
            Presence scans for your trainer&apos;s Bluetooth beacon only during scheduled session
            windows. It records session slot sightings, signal strength, and device readiness. It
            never collects GPS location, Wi-Fi/Bluetooth MAC addresses, contacts, or advertising
            IDs. You may leave the programme or request export/erasure anytime in Settings.
          </Text>
          <GlassButton
            label="I agree and consent"
            variant="primary"
            loading={loading}
            onPress={() => void handleAcceptConsent()}
          />
        </GlassCard>
      ) : null}

      {step === 'ble' ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            4. Bluetooth permission
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 21 }}>
            {Platform.OS === 'ios'
              ? 'iOS delivers background BLE discoveries only while Bluetooth permission is enabled. Swiping the app closed stops background detection until reopened.'
              : 'Android requires Bluetooth permission (and fine location on Android 11 and below) solely to scan for your trainer beacon.'}
          </Text>
          <GlassButton
            label="Grant Bluetooth permission"
            variant="primary"
            onPress={() => void handleBlePermission()}
          />
          {needsSettings ? (
            <GlassButton label="Open app settings" onPress={() => void openSettingsDeepLink()} />
          ) : null}
        </GlassCard>
      ) : null}

      {step === 'notifications' ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            5. Notification permission
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 21 }}>
            Used to keep Android tracking active during sessions and alert you if Bluetooth turns
            off.
          </Text>
          <GlassButton
            label="Allow notifications"
            variant="primary"
            onPress={() => void handleNotifications()}
          />
          <GlassButton
            label="Skip for now"
            onPress={() => {
              if (Platform.OS === 'android') setStep('battery');
              else {
                if (redeemed) setTraineeToken(redeemed.deviceToken);
                router.replace('/(trainee)/home');
              }
            }}
          />
        </GlassCard>
      ) : null}

      {step === 'battery' ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            6. Battery guide ({guide.manufacturer})
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14 }}>{guide.title}</Text>
          <View style={{ gap: 6 }}>
            {guide.steps.map((s) => (
              <Text key={s} style={{ color: tokens.text, fontSize: 14, lineHeight: 20 }}>
                • {s}
              </Text>
            ))}
          </View>
          <GlassButton label="Open battery settings" onPress={() => void openBatterySettings()} />
          <GlassButton label="Finish setup" variant="primary" onPress={() => void handleFinish()} />
        </GlassCard>
      ) : null}
    </ScreenShell>
  );
}
