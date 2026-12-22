import type { UiLanguage } from './language';

export type AuthCopy = {
  backHome: string;
  signedInTitle: string;
  signedInSubtitle: string;
  openApp: string;
  signOut: string;
  loginTitle: string;
  registerTitle: string;
  verifyTitle: string;
  forgotTitle: string;
  resetOtpTitle: string;
  resetTitle: string;
  loginSubtitle: string;
  registerSubtitle: string;
  verifySubtitle: string;
  forgotSubtitle: string;
  resetOtpSubtitle: string;
  resetSubtitle: string;
  loginTab: string;
  registerTab: string;
  firstName: string;
  lastName: string;
  phone: string;
  company: string;
  optional: string;
  email: string;
  password: string;
  newPassword: string;
  passwordPlaceholder: string;
  passwordWarning: string;
  otpLabel: string;
  otpDigitLabel: string;
  otpPlaceholder: string;
  submitting: string;
  registerAction: string;
  sendCodeAction: string;
  verifyAction: string;
  resetOtpAction: string;
  resetAction: string;
  loginAction: string;
  or: string;
  googleContinue: string;
  forgotPassword: string;
  resendCode: string;
  backToLogin: string;
  rateLimited: string;
  googleFailed: string;
  googleCancelled: string;
  serverUnavailable: string;
  emailNotConfigured: string;
  codeSendFailed: string;
  newCodeSent: string;
  invalidOtp: string;
  emailVerified: string;
  forgotNeedsSmtp: string;
  forgotCodeSent: string;
  resetLinkInvalid: string;
  passwordTooShort: string;
  passwordChanged: string;
  passwordUpdated: string;
  namesRequired: string;
  registrationUnavailable: string;
  unverifiedLoginCodeSent: string;
  existingAccountLogin: string;
  checkEmailCode: string;
  confirmEmailCode: string;
  authError: string;
  googleNotConfigured: string;
  googleUnexpectedRedirect: string;
  googleError: string;
  signOutSuccess: string;
  signOutError: string;
  codeSentTo: string;
  loadingSession: string;
  showPassword: string;
  hidePassword: string;
  invalidCredentials: string;
  accountExists: string;
  emailNotConfirmed: string;
  invalidEmail: string;
  accountCreated: string;
  language: string;
};

export const authCopy: Record<UiLanguage, AuthCopy> = {
  ru: {
    backHome: 'Главная страница',
    signedInTitle: 'Вы вошли в Scanviora',
    signedInSubtitle: 'Ваша серверная сессия активна.',
    openApp: 'Открыть Scanviora AI',
    signOut: 'Выйти',
    loginTitle: 'С возвращением',
    registerTitle: 'Создать аккаунт',
    verifyTitle: 'Подтвердить email',
    forgotTitle: 'Восстановить пароль',
    resetOtpTitle: 'Ввести код и пароль',
    resetTitle: 'Новый пароль',
    loginSubtitle: 'Войдите, чтобы продолжить работу.',
    registerSubtitle: 'Создайте аккаунт для работы с документами.',
    verifySubtitle: 'Введите шестизначный код из письма.',
    forgotSubtitle: 'Пришлём шестизначный код на ваш email.',
    resetOtpSubtitle: 'Введите код из письма и новый пароль.',
    resetSubtitle: 'Установите новый пароль для аккаунта.',
    loginTab: 'Вход',
    registerTab: 'Регистрация',
    firstName: 'Имя',
    lastName: 'Фамилия',
    phone: 'Телефон',
    company: 'Компания',
    optional: 'необязательно',
    email: 'Email',
    password: 'Пароль',
    newPassword: 'Новый пароль',
    passwordPlaceholder: 'Минимум {min} символов',
    passwordWarning: 'Пароль должен содержать не менее {min} символов.',
    otpLabel: 'Код подтверждения email',
    otpDigitLabel: 'Цифра {number}',
    otpPlaceholder: '000000',
    submitting: 'Подождите...',
    registerAction: 'Зарегистрироваться',
    sendCodeAction: 'Отправить код',
    verifyAction: 'Подтвердить email',
    resetOtpAction: 'Изменить пароль',
    resetAction: 'Сохранить новый пароль',
    loginAction: 'Войти',
    or: 'или',
    googleContinue: 'Продолжить через Google',
    forgotPassword: 'Забыли пароль?',
    resendCode: 'Отправить код ещё раз',
    backToLogin: 'Вернуться ко входу',
    rateLimited: 'Слишком много попыток. Вход снова станет доступен через {seconds} с.',
    googleFailed: 'Не удалось войти через Google. Попробуйте ещё раз или используйте email.',
    googleCancelled: 'Вход через Google не завершён. Попробуйте ещё раз.',
    serverUnavailable: 'Сервер авторизации недоступен.',
    emailNotConfigured: 'Отправка писем не настроена на сервере. Необходимо подключить SMTP.',
    codeSendFailed: 'Не удалось отправить код.',
    newCodeSent: 'Новый код отправлен. Проверьте почту и папку «Спам».',
    invalidOtp: 'Введите шестизначный код из письма.',
    emailVerified: 'Email подтверждён. Теперь войдите с паролем.',
    forgotNeedsSmtp: 'Восстановление пароля по коду требует настройки SMTP.',
    forgotCodeSent: 'Если аккаунт существует, письмо с кодом отправлено. Проверьте почту.',
    resetLinkInvalid: 'Ссылка для сброса пароля недействительна. Запросите новую.',
    passwordTooShort: 'Пароль должен содержать не менее {min} символов.',
    passwordChanged: 'Пароль изменён. Войдите с новым паролем.',
    passwordUpdated: 'Пароль обновлён. Войдите с новым паролем.',
    namesRequired: 'Укажите имя и фамилию.',
    registrationUnavailable: 'Регистрация недоступна: администратор ещё не настроил отправку кодов SMTP.',
    unverifiedLoginCodeSent: 'Для входа сначала подтвердите почту. Код отправлен.',
    existingAccountLogin: 'Этот аккаунт уже создан. Войдите с паролем, чтобы подтвердить email.',
    checkEmailCode: 'Проверьте почту: мы отправили шестизначный код.',
    confirmEmailCode: 'Подтвердите адрес электронной почты. Код отправлен.',
    authError: 'Ошибка авторизации.',
    googleNotConfigured: 'Вход через Google ещё не настроен на сервере. Проверьте GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET.',
    googleUnexpectedRedirect: 'Получен неожиданный адрес Google OAuth.',
    googleError: 'Ошибка Google-входа.',
    signOutSuccess: 'Выход из аккаунта выполнен.',
    signOutError: 'Ошибка выхода.',
    codeSentTo: 'Код отправлен на',
    loadingSession: 'Проверка сессии...',
    showPassword: 'Показать пароль',
    hidePassword: 'Скрыть пароль',
    invalidCredentials: 'Неверный email или пароль.',
    accountExists: 'Аккаунт с таким email уже существует.',
    emailNotConfirmed: 'Email ещё не подтверждён.',
    invalidEmail: 'Введите корректный email.',
    accountCreated: 'Аккаунт создан. Войдите с паролем.',
    language: 'Язык интерфейса',
  },
  en: {
    backHome: 'Home',
    signedInTitle: 'Signed in to Scanviora',
    signedInSubtitle: 'Your server session is active.',
    openApp: 'Open Scanviora AI',
    signOut: 'Sign out',
    loginTitle: 'Welcome back',
    registerTitle: 'Create an account',
    verifyTitle: 'Verify your email',
    forgotTitle: 'Reset your password',
    resetOtpTitle: 'Enter code and password',
    resetTitle: 'New password',
    loginSubtitle: 'Sign in to continue your work.',
    registerSubtitle: 'Create an account to work with documents.',
    verifySubtitle: 'Enter the six-digit code from your email.',
    forgotSubtitle: 'We will send a six-digit code to your email.',
    resetOtpSubtitle: 'Enter the email code and your new password.',
    resetSubtitle: 'Set a new password for your account.',
    loginTab: 'Sign in',
    registerTab: 'Register',
    firstName: 'First name',
    lastName: 'Last name',
    phone: 'Phone',
    company: 'Company',
    optional: 'optional',
    email: 'Email',
    password: 'Password',
    newPassword: 'New password',
    passwordPlaceholder: 'At least {min} characters',
    passwordWarning: 'Password must contain at least {min} characters.',
    otpLabel: 'Email verification code',
    otpDigitLabel: 'Digit {number}',
    otpPlaceholder: '000000',
    submitting: 'Please wait...',
    registerAction: 'Create account',
    sendCodeAction: 'Send code',
    verifyAction: 'Verify email',
    resetOtpAction: 'Change password',
    resetAction: 'Save new password',
    loginAction: 'Sign in',
    or: 'or',
    googleContinue: 'Continue with Google',
    forgotPassword: 'Forgot password?',
    resendCode: 'Resend code',
    backToLogin: 'Back to sign in',
    rateLimited: 'Too many attempts. Try again in {seconds} seconds.',
    googleFailed: 'Google sign-in failed. Try again or use email.',
    googleCancelled: 'Google sign-in was not completed. Please try again.',
    serverUnavailable: 'The authentication server is unavailable.',
    emailNotConfigured: 'Email delivery is not configured on the server. SMTP is required.',
    codeSendFailed: 'Could not send the code.',
    newCodeSent: 'A new code was sent. Check your inbox and spam folder.',
    invalidOtp: 'Enter the six-digit code from your email.',
    emailVerified: 'Email verified. You can now sign in with your password.',
    forgotNeedsSmtp: 'Password recovery by email requires SMTP.',
    forgotCodeSent: 'If the account exists, a code was sent. Check your email.',
    resetLinkInvalid: 'This password reset link is invalid. Request a new one.',
    passwordTooShort: 'Password must contain at least {min} characters.',
    passwordChanged: 'Password changed. Sign in with the new password.',
    passwordUpdated: 'Password updated. Sign in with the new password.',
    namesRequired: 'Enter your first and last name.',
    registrationUnavailable: 'Registration is unavailable because SMTP code delivery is not configured.',
    unverifiedLoginCodeSent: 'Verify your email before signing in. A code was sent.',
    existingAccountLogin: 'This account already exists. Sign in with your password to verify the email.',
    checkEmailCode: 'Check your email. We sent a six-digit code.',
    confirmEmailCode: 'Confirm your email address. A code was sent.',
    authError: 'Authentication error.',
    googleNotConfigured: 'Google sign-in is not configured. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
    googleUnexpectedRedirect: 'Google returned an unexpected OAuth address.',
    googleError: 'Google sign-in error.',
    signOutSuccess: 'Signed out.',
    signOutError: 'Could not sign out.',
    codeSentTo: 'Code sent to',
    loadingSession: 'Checking session...',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    invalidCredentials: 'Incorrect email or password.',
    accountExists: 'An account with this email already exists.',
    emailNotConfirmed: 'Email is not verified yet.',
    invalidEmail: 'Enter a valid email address.',
    accountCreated: 'Account created. Sign in with your password.',
    language: 'Interface language',
  },
  cs: {
    backHome: 'Domovská stránka',
    signedInTitle: 'Jste přihlášeni do Scanviora',
    signedInSubtitle: 'Vaše serverová relace je aktivní.',
    openApp: 'Otevřít Scanviora AI',
    signOut: 'Odhlásit se',
    loginTitle: 'Vítejte zpět',
    registerTitle: 'Vytvořit účet',
    verifyTitle: 'Ověřit e-mail',
    forgotTitle: 'Obnovit heslo',
    resetOtpTitle: 'Zadejte kód a heslo',
    resetTitle: 'Nové heslo',
    loginSubtitle: 'Přihlaste se a pokračujte v práci.',
    registerSubtitle: 'Vytvořte si účet pro práci s dokumenty.',
    verifySubtitle: 'Zadejte šestimístný kód z e-mailu.',
    forgotSubtitle: 'Pošleme vám šestimístný kód na e-mail.',
    resetOtpSubtitle: 'Zadejte kód z e-mailu a nové heslo.',
    resetSubtitle: 'Nastavte nové heslo ke svému účtu.',
    loginTab: 'Přihlášení',
    registerTab: 'Registrace',
    firstName: 'Jméno',
    lastName: 'Příjmení',
    phone: 'Telefon',
    company: 'Společnost',
    optional: 'nepovinné',
    email: 'E-mail',
    password: 'Heslo',
    newPassword: 'Nové heslo',
    passwordPlaceholder: 'Nejméně {min} znaků',
    passwordWarning: 'Heslo musí obsahovat nejméně {min} znaků.',
    otpLabel: 'Ověřovací kód e-mailu',
    otpDigitLabel: 'Číslice {number}',
    otpPlaceholder: '000000',
    submitting: 'Čekejte prosím...',
    registerAction: 'Vytvořit účet',
    sendCodeAction: 'Odeslat kód',
    verifyAction: 'Ověřit e-mail',
    resetOtpAction: 'Změnit heslo',
    resetAction: 'Uložit nové heslo',
    loginAction: 'Přihlásit se',
    or: 'nebo',
    googleContinue: 'Pokračovat přes Google',
    forgotPassword: 'Zapomněli jste heslo?',
    resendCode: 'Odeslat kód znovu',
    backToLogin: 'Zpět k přihlášení',
    rateLimited: 'Příliš mnoho pokusů. Zkuste to znovu za {seconds} s.',
    googleFailed: 'Přihlášení přes Google se nezdařilo. Zkuste to znovu nebo použijte e-mail.',
    googleCancelled: 'Přihlášení přes Google nebylo dokončeno. Zkuste to znovu.',
    serverUnavailable: 'Server ověřování není dostupný.',
    emailNotConfigured: 'Odesílání e-mailů není na serveru nastaveno. Je nutné SMTP.',
    codeSendFailed: 'Kód se nepodařilo odeslat.',
    newCodeSent: 'Nový kód byl odeslán. Zkontrolujte poštu a složku spam.',
    invalidOtp: 'Zadejte šestimístný kód z e-mailu.',
    emailVerified: 'E-mail je ověřen. Nyní se přihlaste heslem.',
    forgotNeedsSmtp: 'Obnovení hesla e-mailem vyžaduje SMTP.',
    forgotCodeSent: 'Pokud účet existuje, byl odeslán kód. Zkontrolujte e-mail.',
    resetLinkInvalid: 'Odkaz pro obnovení hesla je neplatný. Vyžádejte nový.',
    passwordTooShort: 'Heslo musí obsahovat nejméně {min} znaků.',
    passwordChanged: 'Heslo bylo změněno. Přihlaste se novým heslem.',
    passwordUpdated: 'Heslo bylo aktualizováno. Přihlaste se novým heslem.',
    namesRequired: 'Zadejte jméno a příjmení.',
    registrationUnavailable: 'Registrace není dostupná, protože odesílání kódů SMTP není nastaveno.',
    unverifiedLoginCodeSent: 'Před přihlášením ověřte e-mail. Kód byl odeslán.',
    existingAccountLogin: 'Tento účet již existuje. Přihlaste se heslem a ověřte e-mail.',
    checkEmailCode: 'Zkontrolujte e-mail. Odeslali jsme šestimístný kód.',
    confirmEmailCode: 'Potvrďte e-mailovou adresu. Kód byl odeslán.',
    authError: 'Chyba ověřování.',
    googleNotConfigured: 'Přihlášení přes Google není na serveru nastaveno. Zkontrolujte GOOGLE_CLIENT_ID a GOOGLE_CLIENT_SECRET.',
    googleUnexpectedRedirect: 'Google vrátil neočekávanou adresu OAuth.',
    googleError: 'Chyba přihlášení přes Google.',
    signOutSuccess: 'Byli jste odhlášeni.',
    signOutError: 'Odhlášení se nezdařilo.',
    codeSentTo: 'Kód byl odeslán na',
    loadingSession: 'Kontrola relace...',
    showPassword: 'Zobrazit heslo',
    hidePassword: 'Skrýt heslo',
    invalidCredentials: 'Nesprávný e-mail nebo heslo.',
    accountExists: 'Účet s tímto e-mailem již existuje.',
    emailNotConfirmed: 'E-mail zatím není ověřen.',
    invalidEmail: 'Zadejte platnou e-mailovou adresu.',
    accountCreated: 'Účet byl vytvořen. Přihlaste se heslem.',
    language: 'Jazyk rozhraní',
  },
};

export function formatAuthCopy(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));
}
