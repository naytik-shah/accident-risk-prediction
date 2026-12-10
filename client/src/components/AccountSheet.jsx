import { useState } from 'react';
import Modal, { ChipButton, FormError, PrimaryButton } from './Modal';
import Icon from './Icon';

/**
 * v3 account panel (TRD §21, §24): who is logged in, "Share my trip" (with its privacy notice),
 * the admin-only simulated trip, and log out.
 */
export default function AccountSheet({ open, onClose, desktop, auth, trip, simulating, onSimulate, onStopSimulation, myReports }) {
  const [notice, setNotice] = useState(false);
  const [error, setError] = useState(null);
  const u = auth.user;
  if (!u) return null;

  const close = () => {
    setNotice(false);
    setError(null);
    onClose();
  };
  const startTrip = async () => {
    setError(null);
    if (await trip.start()) close();
  };
  const run = async (fn) => {
    setError(null);
    try {
      await fn();
      close();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={close} desktop={desktop} caption={u.isAdmin ? 'Your account · admin' : 'Your account'} title={notice ? 'Share my trip' : u.name}>
      {notice ? (
        <div className="space-y-3">
          <p className="t2 text-[12.5px] leading-snug">
            While sharing, this page sends your phone's location every ~10 seconds so the map can show how fast traffic is moving on each road stretch.
          </p>
          <ul className="t2 space-y-1 text-[12.5px] leading-snug">
            {[
              'Others see only an anonymous dot and its speed — never your name.',
              'Speeds are used only after you have moved 200 m, so parking or waiting does not count.',
              'Points are deleted automatically after 30 minutes.',
              'Keep this page open; it stops when you tap Stop or close it.',
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <Icon name="check" size={13} stroke={2.4} className="mt-[2px] shrink-0 text-[var(--accent)]" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <FormError>{error ?? trip.error}</FormError>
          <PrimaryButton type="button" onClick={startTrip}>
            <Icon name="nav" size={14} stroke={2} /> Start sharing
          </PrimaryButton>
          <ChipButton onClick={() => setNotice(false)} className="w-full">
            Back
          </ChipButton>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="t2 text-[12.5px]">{u.email}</p>
          <p className="t3 text-[11.5px]">
            {myReports} active report{myReports === 1 ? '' : 's'} from you on the map.
          </p>
          <div className="pt-1" />
          {trip.sharing ? (
            <ChipButton onClick={() => run(trip.stop)} className="w-full">
              <Icon name="close" size={14} stroke={2.2} /> Stop sharing my trip
            </ChipButton>
          ) : (
            <ChipButton onClick={() => setNotice(true)} className="w-full">
              <Icon name="nav" size={14} stroke={2} /> Share my trip
            </ChipButton>
          )}
          {u.isAdmin &&
            (simulating ? (
              <ChipButton onClick={() => run(onStopSimulation)} className="w-full">
                <Icon name="close" size={14} stroke={2.2} /> Stop the simulated trip
              </ChipButton>
            ) : (
              <ChipButton onClick={() => run(onSimulate)} className="w-full">
                <Icon name="car" size={14} stroke={2} /> Simulate a trip (demo)
              </ChipButton>
            ))}
          {u.isAdmin && (
            <p className="t3 text-[11px] leading-snug">
              The simulated trip drives Thane → Sion on the Eastern Express Highway with a jam near Vikhroli. It is labelled “Simulated” everywhere and expires in
              15 minutes.
            </p>
          )}
          <FormError>{error}</FormError>
          <ChipButton onClick={() => run(auth.logout)} className="w-full">
            <Icon name="logout" size={14} stroke={2} /> Log out
          </ChipButton>
        </div>
      )}
    </Modal>
  );
}
