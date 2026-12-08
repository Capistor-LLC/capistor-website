const arabicErrors: Record<string,string> = {
  "Hourly work is unavailable for this order.": "تسجيل ساعات العمل غير متاح لهذا الطلب.",
  "Hourly order unavailable": "هذا الطلب بنظام الساعات غير متاح.",
  "Hourly block unavailable": "الساعات المعتمدة غير متاحة.",
  "Choose and authorize the engineering hours before paying.": "اختر عدد ساعات العمل الهندسي واعتمده قبل الدفع.",
  "Only the client may authorize paid hours.": "يمكن للعميل وحده اعتماد الساعات المدفوعة.",
  "Use a paired companion for native activity tracking.": "استخدم تطبيقًا مرافقًا مقترنًا لتسجيل النشاط على جهازك.",
  "Pair the companion only with a paid active hourly order.": "يمكن اقتران التطبيق المرافق بطلب مدفوع وقيد العمل بنظام الساعات فقط.",
  "A scoped companion pairing is required.": "يلزم اقتران التطبيق المرافق بهذا المشروع.",
  "Companion pairing expired or was revoked": "انتهت صلاحية اقتران التطبيق المرافق أو أُلغي الاقتران.",
  "Companion pairing expired or was revoked.": "انتهت صلاحية اقتران التطبيق المرافق أو أُلغي الاقتران.",
  "Companion activity checks are too frequent.": "الفاصل بين عمليات التحقق من النشاط قصير جدًا.",
  "Engineering staff required": "يتطلب هذا الإجراء صلاحية ضمن فريق الهندسة.",
  "Hourly estimate changed": "تغيّر تقدير الساعات. راجع أحدث تقدير ثم أعد المحاولة.",
  "Signed or payment-started scope is locked": "لا يمكن تعديل نطاق العمل بعد توقيع الاتفاق أو بدء الدفع.",
  "Invalid hourly estimate": "تحقّق من عدد الساعات والسعر ونطاق العمل.",
  "Hourly authorization is locked": "لا يمكن تعديل الساعات المعتمدة في حالة الطلب الحالية.",
  "Choose hours within the agreed estimate": "اختر عدد الساعات ضمن النطاق المقدّر.",
  "Reviewed contract template required": "يلزم قالب اتفاق معتمد لإتمام الموافقة.",
  "Only the timer owner may pause it": "يمكن لمن بدأ المؤقّت إيقافه مؤقتًا.",
  "A settled authorized block is required for reconciliation": "تتطلب التسوية ساعات معتمدة تم سدادها.",
  "Paid active authorized hourly block required": "يتطلب تسجيل العمل طلبًا مدفوعًا وقيد العمل بساعات معتمدة.",
  "Findings too long": "تتجاوز النتائج الحد الأقصى لعدد الأحرف.",
  "Choose approved deliverables from this order": "اختر الملفات المعتمدة في هذا الطلب.",
  "Describe the scoped work before tracking": "صِف العمل ضمن النطاق المتفق عليه قبل بدء التتبّع.",
  "Another engineer is tracking this order": "يسجّل مهندس آخر وقت العمل لهذا الطلب الآن.",
  "Pause your other project timer first": "أوقف مؤقّت المشروع الآخر مؤقتًا أولًا.",
  "Start the timer before sending activity": "شغّل المؤقّت قبل إرسال بيانات النشاط.",
  "Enter a valid completed work interval": "أدخل فترة صالحة لعمل منجز.",
  "Pause the running timer before entering time": "أوقف المؤقّت مؤقتًا قبل إدخال الوقت يدويًا.",
  "Manual entry exceeds authorized time": "يتجاوز الإدخال اليدوي الساعات المعتمدة.",
  "This work interval overlaps recorded time": "تتداخل فترة العمل هذه مع وقت مسجّل.",
  "Owner or admin approval required for time credits": "تتطلب إعادة الساعات إلى الرصيد موافقة المالك أو المسؤول.",
  "Choose an uncredited time entry and explain the credit": "اختر قيدًا لم تُعَد ساعاته إلى الرصيد، واذكر سبب التسوية.",
  "Owner or admin reconciliation required": "يمكن للمالك أو المسؤول إجراء التسوية.",
  "Record the unused-time reconciliation decision": "دوّن القرار المتفق عليه بشأن تسوية الساعات غير المستخدمة.",
  "Unsupported hourly action": "هذا الإجراء غير متاح لنظام الساعات.",
  "Revise scope through the hourly estimate": "عدّل نطاق العمل من خلال تقدير الساعات.",
  "Hourly tax setup needs a separate approved quote": "يتطلب إعداد الضريبة لهذا الطلب عرض سعر منفصلًا ومعتمدًا.",
  "Hourly currency is locked": "لا يمكن تغيير عملة هذا الطلب.",
  "Hourly authorized amount is locked": "لا يمكن تغيير المبلغ المعتمد لهذا الطلب.",
  "Client hours authorization required": "يلزم اعتماد العميل للساعات.",
  "Client must authorize hours before the contract is issued": "يجب أن يعتمد العميل الساعات قبل إصدار الاتفاق.",
  "The service is temporarily unavailable.": "الخدمة غير متاحة مؤقتًا. أعد المحاولة لاحقًا.",
  "The request could not be completed.": "تعذّر إتمام الطلب. أعد المحاولة.",
  "Failed to fetch": "تعذّر الاتصال بالخدمة. تحقّق من اتصالك بالإنترنت وأعد المحاولة.",
};

export function hourlyError(message:string, arabic:boolean) {
  if (!arabic) return message;
  return Object.prototype.hasOwnProperty.call(arabicErrors,message) ? arabicErrors[message] : "تعذّر إتمام الطلب. أعد المحاولة.";
}

const arabicEntryKinds: Record<string,string> = {timer:"مؤقّت",manual:"إدخال يدوي",credit:"تسوية ساعات"};

export function hourlyEntryKind(kind:string, arabic:boolean) {
  return arabic && Object.prototype.hasOwnProperty.call(arabicEntryKinds,kind) ? arabicEntryKinds[kind] : kind;
}
