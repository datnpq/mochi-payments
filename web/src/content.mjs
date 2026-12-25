/* Single source for the page (index.html, en/index.html) and landing-copy.md.
   Edit here, then run: node web/src/build.mjs */
export const SRC = {
  lsMigration: 'https://docs.lemonsqueezy.com/migration',
  lsFaq: 'https://docs.lemonsqueezy.com/migration/faq',
  stripeElig: 'https://docs.stripe.com/payments/managed-payments/eligibility',
  stripeFee: 'https://support.stripe.com/questions/managed-payments-pricing',
  stripePricing: 'https://stripe.com/us/pricing',
  stripeExport: 'https://docs.stripe.com/get-started/data-migrations/pan-export',
  dodo: 'https://dodopayments.com/pricing',
  dodoCountries: 'https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories',
  dodoMove: 'https://dodopayments.com/blogs/lemon-squeezy-shutting-down-migrate-to-dodo-payments',
  creem: 'https://www.creem.io/pricing',
  creemCountries: 'https://docs.creem.io/merchant-of-record/supported-countries',
  polar: 'https://polar.sh/docs/merchant-of-record/fees',
  polarPayout: 'https://polar.sh/resources/pricing',
  polarCountries: 'https://polar.sh/docs/merchant-of-record/supported-countries',
  paddle: 'https://www.paddle.com/pricing',
  paddleCountries: 'https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle',
  sbv: 'https://baochinhphu.vn/xuat-khau-dich-vu-co-duoc-nhan-tien-qua-to-chuc-trung-gian-thanh-toan-102261125105408782.htm',
  paddlePayout: 'https://paddle.com/support/can-i-be-paid-in-my-local-currency',
};
const a = (k, t) => `<a href="${SRC[k]}">${t}</a>`;
export const MAIL = 'hello@mochipayments.com';
export const CONSENT_VERSION = '2026-12-24';

export const vi = {
  lang: 'vi', other: { label: 'English', short: 'EN' },
  meta: {
    title: 'Mochi Payments: bán SaaS khắp thế giới, phí nói rõ từ đầu',
    desc: 'Lemon Squeezy dừng xử lý thanh toán ngày 31/3/2027. Mochi đang xây một Merchant of Record cho dev Việt Nam và châu Á, phí 4.5% + $0.40. Chưa chạy, đang mở danh sách chờ.',
    ogTitle: 'Bán khắp thế giới, phí nói rõ từ đầu',
    ogDesc: 'Merchant of Record cho dev Việt Nam và châu Á phải rời Lemon Squeezy trước 31/3/2027. Đang mở danh sách chờ.',
    ogAlt: 'Chiếc bánh mochi cắt lát theo tiền của một đơn $30: chuyển cho bạn $26.75, trước phí ngân hàng.',
  },
  skip: 'Tới nội dung chính', cta: 'Vào danh sách chờ', langNav: 'Ngôn ngữ',
  hero: {
    h: 'Bán khắp thế giới, phí nói rõ từ đầu',
    sub: 'Lemon Squeezy dừng xử lý thanh toán ngày 31/3/2027, còn Stripe Managed Payments chưa nhận seller ở Việt Nam. Mochi sẽ đứng tên bán hàng cho bạn, lo thuế ở nước người mua, rồi chuyển USD vào tài khoản USD của bạn ở ngân hàng Việt Nam.',
    status: 'Mochi chưa chạy. Tụi mình đang xây và nhận đăng ký từ bây giờ.',
    fig: 'Một đơn $30, cắt đúng tỉ lệ',
    inside: 'trước phí ngân hàng',
    legend: [['Phí Mochi', 'fee'], ['Giữ 60 ngày rồi trả bạn', 'reserve'], ['Chuyển cho bạn, trước phí ngân hàng', 'now']],
    more: 'Xem cách tính',
  },
  deadline: {
    h: 'Tới 31/3, gia hạn subscription cũng dừng',
    days: (n) => n > 1 ? `Còn ${n} ngày` : n === 1 ? 'Còn 1 ngày' : n === 0 ? 'Hôm nay là ngày cuối' : 'Lemon Squeezy đã dừng xử lý thanh toán',
    static: 'Hạn chót: 31/3/2027',
    p: `Lemon Squeezy đã nói rõ là ${a('lsFaq', 'không gia hạn thêm')}. Hãng khuyên seller ${a('lsMigration', 'bắt đầu chuyển muộn nhất giữa tháng 1/2027')}, vì cả quá trình có thể mất tới 8 tuần.`,
    marks: [['16/11/2026', 'Ngừng nhận đăng ký mới'], ['Giữa tháng 1/2027', 'Muộn nhất nên bắt đầu chuyển'], ['31/3/2027', 'Dừng mọi giao dịch, kể cả gia hạn']],
    today: 'Hôm nay',
  },
  gap: {
    h: 'Stripe Managed Payments chừa mình ra',
    p: `Đây là nơi Lemon Squeezy hướng seller chuyển sang. Ở châu Á - Thái Bình Dương, Stripe ${a('stripeElig', 'chỉ nhận doanh nghiệp')} ở Úc, Hồng Kông, Nhật và Singapore.`,
    outLabel: 'Không có trong danh sách', out: ['Việt Nam', 'Indonesia', 'Ấn Độ', 'Philippines', 'Thái Lan', 'Malaysia'],
    p2: `Lemon Squeezy gợi ý hai hướng: ${a('lsFaq', 'mở pháp nhân ở nước được hỗ trợ')}, hoặc đổi nhà cung cấp. Nếu đổi, Mochi không phải lựa chọn duy nhất: ${a('dodoCountries', 'Dodo Payments')}, ${a('creemCountries', 'Creem')} và ${a('polarCountries', 'Polar')} đều ghi có nhận seller Việt Nam, và cả ba đang chạy rồi.`,
  },
  how: {
    h: 'Mochi sẽ làm việc thế nào',
    steps: [
      ['Chép cửa hàng sang', 'Bạn dán API key của Lemon Squeezy. Mochi đọc sản phẩm, variant, mã giảm giá và khách hàng, cho bạn xem lại trước khi tạo.'],
      ['Mochi đứng tên bán', 'Người mua mua từ Mochi Payments Inc. Tụi mình tính và nộp VAT, GST, sales tax ở những nơi đã đăng ký thuế, xử lý hoàn tiền và chargeback.'],
      ['Bạn nhận USD', 'Mochi chuyển tiền vào ngày 10 hàng tháng, từ $50 trở lên, gồm các khoản đã qua 7 ngày chờ kể từ lúc tiền về Mochi. Trúng ngày ngân hàng Mỹ nghỉ thì chuyển vào ngày làm việc kế tiếp. Khoản nào chưa đủ 7 ngày thì sang kỳ tháng sau. Ở Việt Nam, tiền vào tài khoản USD của bạn tại ngân hàng trong nước. Trả bằng IDR và INR đang trong kế hoạch, còn tùy nhà cung cấp và quy định từng nước.'],
    ],
    note: `Trước đơn hàng đầu tiên, tụi mình phải có đủ bốn thứ, và chưa thứ nào là chắc chắn: hợp đồng với ngân hàng thanh toán, kho giữ thẻ đạt PCI DSS Level 1, đăng ký thuế ở các thị trường mở bán, và Lemon Squeezy chấp nhận Mochi là nơi nhận dữ liệu thẻ. Xong mục nào, tụi mình email cho danh sách chờ mục đó.`,
  },
  moves: {
    h: 'Cái gì chuyển được, cái gì không',
    p: 'Chuyện này do luật thẻ và Lemon Squeezy quyết định, nên đi bên nào cũng gặp gần như nhau.',
    groups: [
      ['Chuyển bằng API key', [['Sản phẩm, variant, mã giảm giá, khách hàng', 'Công cụ chép của Mochi lo phần này.']]],
      ['Chuyển được, nhưng phải xin', [['Subscription trả bằng thẻ', `Bạn gửi form trong ${a('lsMigration', 'Settings > Migration')} của Lemon Squeezy. Dữ liệu thẻ đi thẳng tới một bên ${a('stripeExport', 'đạt PCI DSS Level 1')}, không đi qua API key và không qua tay bạn.`]]],
      ['Khách phải đăng ký lại', [
        ['Subscription trả bằng PayPal', `${a('dodoMove', 'Không chuyển sang bên nào được')}. Lemon Squeezy khuyên cân nhắc tắt PayPal ở checkout ngay từ bây giờ.`],
        ['Apple Pay, Google Pay', `Khách ${a('dodoMove', 'phải thêm lại thẻ')}.`],
        ['Cash App Pay', `Chỉ ${a('lsMigration', 'chuyển sang Stripe Managed Payments')}.`],
        ['Thẻ phát hành ở Ấn Độ', `Quy định lưu thẻ của Ấn Độ ${a('dodoMove', 'không cho chuyển')}.`],
      ]],
      ['Ở lại Lemon Squeezy', [['Lịch sử thanh toán', 'Nhớ xuất đơn hàng, khách hàng và subscription về máy trước 31/3/2027.']]],
    ],
  },
  price: {
    h: '4.5% + $0.40, tính tới đồng cuối cùng',
    p: 'Nhập giá của bạn. Phần giữ lại vẫn là tiền của bạn, chỉ về trễ hơn. Ngân hàng còn thu phí chuyển tiền, mức phí tùy ngân hàng nên chưa có trong bảng.',
    fPrice: 'Giá bán, chưa thuế (USD)', fTax: 'Thuế của người mua',
    taxes: [['0', 'Không thuế'], ['1000', '10%'], ['1900', '19% (Đức)'], ['2000', '20% (Anh)']],
    fFx: 'Nhận tiền bằng', fx: [['0', 'USD (không phí đổi tiền)'], ['100', 'IDR, INR, dự kiến (1.0%)'], ['80', 'IDR, INR, dự kiến (0.8%)']],
    caption: 'Tiền của một đơn hàng',
    rows: { total: 'Người mua trả', tax: 'Thuế Mochi nộp thay', fee: 'Phí Mochi: 4.5% trên tổng tiền + $0.40', reserve: 'Giữ lại 5% trong 60 ngày', fx: 'Mochi đổi tiền', now: 'Chuyển cho bạn ở kỳ trả tiền', later: 'Chuyển thêm ở kỳ trả sau 60 ngày', received: 'Tổng cộng, trước phí ngân hàng', cost: 'Chi phí trả cho Mochi' },
    bad: 'Nhập giá từ $1 đến $10,000.',
    notes: [
      'Phí tính trên tổng tiền người mua trả, có cả thuế, và không hoàn lại khi refund hoặc chargeback.',
      'Trả bằng USD thì Mochi không đổi tiền và không lấy chênh lệch. Khi bạn bán USD lấy VND, ngân hàng của bạn áp tỷ giá của họ.',
      'Chuyển USD quốc tế có phí. Ngân hàng gửi, ngân hàng trung gian và ngân hàng của bạn đều có thể thu, mức phí tùy ngân hàng. Khoản chuyển càng nhỏ, phí chiếm phần càng lớn, nên hãy hỏi ngân hàng của bạn trước.',
      'Trả bằng IDR và INR mới là dự kiến. Khi có, Mochi đổi theo tỷ giá thị trường (mid-market) cộng 1.0%, còn 0.8% nếu tháng trước tụi mình trả bạn từ $10,000.',
      'Mức giữ lại thường là 5% trong 60 ngày. Tài khoản rủi ro cao hơn có thể lên tới 10% trong 90 ngày.',
      'Mỗi chargeback tốn $15, thắng hay thua cũng vậy.',
      'Tiền thật được làm tròn theo từng kỳ trả, có thể lệch vài cent.',
    ],
  },
  cmp: {
    h: 'So phí với các bên khác', asof: 'Giá công khai, tụi mình kiểm tra ngày 24/12/2026. Ví dụ là đơn $30 không thuế, chưa tính phí rút tiền. Nhớ xem lại trang gốc trước khi quyết định.',
    head: ['', 'Phí bán hàng', 'Mua một lần, thẻ Mỹ', 'Subscription, thẻ ngoài Mỹ', 'Rút tiền, đổi tiền', 'Seller Việt Nam'],
    rows: [
      ['Mochi', 'Chưa chạy', '4.5% + $0.40', '$1.75', '$1.75', 'Trả USD, Mochi không đổi tiền. Phí chuyển tiền tùy ngân hàng. Giữ lại 5% trong 60 ngày.', 'Sẽ nhận'],
      ['Creem', '', a('creem', '3.9% + $0.40'), '$1.57', '$1.57', a('creemCountries', '7 EUR/USD hoặc 1% mỗi lần rút, lấy mức cao hơn'), a('creemCountries', 'Có')],
      ['Dodo Payments', '', a('dodo', '4% + $0.40, thêm 1.5% ngoài Mỹ, thêm 0.5% subscription'), '$1.60', '$2.20', a('dodo', '$5 nếu rút dưới $1,000. Không ghi tỷ lệ đổi tiền.'), a('dodoCountries', 'Có')],
      ['Polar', 'Gói Starter', a('polar', '5% + $0.50, thêm 1.5% thẻ ngoài Mỹ'), '$2.00', '$2.45', a('polarPayout', 'Phí Stripe: $2 mỗi tháng có rút, 0.25% + $0.25 mỗi lần rút, đổi tiền 1% ngoài EU'), a('polarCountries', 'Có')],
      ['Paddle', '', a('paddle', '5% + $0.50'), '$2.00', '$2.00', a('paddlePayout', 'Đổi tiền tới 1.5%'), a('paddleCountries', 'Không nằm trong nhóm bị loại')],
      ['Stripe Managed Payments', '', `${a('stripeFee', '3.5% cộng phí xử lý thẻ')}, ví dụ ${a('stripePricing', '2.9% + $0.30 ở Mỹ')}`, '$2.22', 'Từ $2.43, chưa gồm phí thẻ quốc tế', 'Tùy tài khoản Stripe', a('stripeElig', 'Không')],
    ],
    note: `Nói thẳng: Creem có phí bán hàng thấp hơn Mochi, và Dodo rẻ hơn khi khách mua một lần bằng thẻ Mỹ. Seller từ Lemon Squeezy qua Stripe được ${a('lsMigration', 'giảm 3.5% còn 1.5% tới 1/12/2027')}. Nếu bạn chỉ cần phí thấp nhất, cứ tính thử từng bên với số thật của mình.`,
  },
  kiba: {
    h: 'Kiba Shield canh cửa thanh toán',
    ps: [
      'Kiba Shield là bộ chống gian lận tụi mình đang tự xây. Nó sẽ chấm rủi ro mỗi lượt thanh toán trước khi trừ tiền, rồi cho qua, yêu cầu xác thực thêm với ngân hàng, hoặc chặn.',
      'Khi Mochi đứng tên bán hàng, chargeback của mọi seller dồn về cùng một chỗ. Một cửa hàng bị quẹt thẻ trộm có thể làm khó tất cả. Vì vậy tụi mình xét duyệt seller trước, và có thể tăng mức giữ lại hoặc tạm dừng tài khoản khi chargeback vượt ngưỡng trong hợp đồng.',
      'Kiba chưa chạy với giao dịch thật, nên chưa có con số hiệu quả nào để khoe.',
    ],
  },
  ai: {
    h: 'Bán credit AI, trừ theo từng request',
    p: 'Khách nạp credit trước. Mỗi lần gọi model, Mochi trừ ví một lần duy nhất, kể cả khi app của bạn gửi trùng request. Gần hết thì tự nạp, nếu khách đã bật.',
    demo: 'Ví thử, chạy ngay trên trang này', balance: 'Credit còn lại', run: 'Chạy một request (120 credit)', auto: 'Tự nạp 1,000 credit khi còn dưới 200', reset: 'Làm lại',
    log: { start: 'Khách nạp 1,000 credit', use: 'Trừ 120 credit', top: 'Tự nạp 1,000 credit', no: 'Từ chối: không đủ credit, ví giữ nguyên' },
    foot: 'Credit chưa dùng được hoàn trong 14 ngày. Credit đã dùng thì không, trừ khi luật bảo vệ người tiêu dùng nơi khách ở quy định khác.',
    nojs: 'Ví dụ: ví có 1,000 credit, một request tốn 120, còn lại 880.',
  },
  faq: {
    h: 'Hỏi thẳng, đáp thẳng',
    items: [
      ['Mochi chạy chưa?', 'Chưa. Hôm nay bạn chưa thể nhận thanh toán qua Mochi. Trang này để tụi mình biết ai cần, cần gì và cần lúc nào.'],
      ['Lỡ Mochi không kịp ngày 31/3 thì sao?', 'Chuyện đó có thể xảy ra. Nếu tới 15/1/2027 bạn chưa nhận được email của tụi mình xác nhận nhận được dữ liệu thẻ từ Lemon Squeezy, hãy bắt đầu chuyển sang một bên đang chạy. Đừng để doanh thu gia hạn phụ thuộc vào lời hứa của tụi mình.'],
      ['Tôi có nên chờ Mochi không?', 'Nếu bạn đang có subscription gia hạn đều, đừng chờ. Chuyển sang bên đang chạy trước, rồi qua Mochi sau nếu thấy đáng. Nếu bạn sắp ra sản phẩm mới hoặc chưa có doanh thu định kỳ, để lại email là đủ.'],
      ['Mochi khác gì Dodo, Creem, Polar hay Paddle?', 'Tụi mình muốn làm tốt ba thứ: hỗ trợ và giấy tờ thuế bằng tiếng Việt, ví credit AI có sẵn, và cho xem trọn chi phí của một đơn, gồm cả phần giữ lại và những khoản phí ngân hàng tụi mình không quyết được. Trả tiền cho seller Việt Nam thì không phải chỉ Mochi làm được, và Creem đang có phí thấp hơn. Các bên kia còn có lợi thế lớn là đã chạy thật.'],
      ['Merchant of Record là gì?', 'Là bên đứng tên bán hàng trên giấy tờ. Người mua mua từ Mochi, Mochi mua quyền bán lại từ bạn. Vì vậy Mochi chịu trách nhiệm tính và nộp thuế bán hàng, còn bạn nhận một khoản tiền kèm một bảng kê.'],
      ['Có cần mở công ty Mỹ không?', 'Tụi mình thiết kế để không cần. Bạn đăng ký với tư cách cá nhân hoặc công ty trong nước, qua bước xác minh danh tính và điền form thuế Mỹ: W-8BEN cho cá nhân, W-8BEN-E cho công ty ngoài Mỹ. Riêng cách trả tiền cho cá nhân ở Việt Nam, tụi mình còn đang kiểm tra.'],
      ['Sao không trả bằng VND?', `Vì quy định ngoại hối. Theo ${a('sbv', 'trả lời của Ngân hàng Nhà nước trên Báo Điện tử Chính phủ ngày 25/11/2026')}, doanh nghiệp xuất khẩu dịch vụ phải chuyển toàn bộ ngoại tệ thu được vào tài khoản ngoại tệ tại ngân hàng được phép ở Việt Nam. Nhận về bằng VND qua trung gian thanh toán là không phù hợp. Vì vậy tụi mình dự định trả USD vào tài khoản USD của bạn, rồi bạn bán USD cho ngân hàng khi cần VND. Câu trả lời đó nói về doanh nghiệp. Trường hợp cá nhân, tụi mình còn đang kiểm tra nên chưa hứa gì. Bạn nên hỏi trước ngân hàng xem cần giấy tờ gì.`],
      ['Thuế thu nhập ở Việt Nam thì sao?', 'Bạn vẫn tự kê khai và nộp. Mochi chỉ lo thuế trên đơn hàng ở nước người mua. Hiệp định thuế Mỹ - Việt ký năm 2015 chưa có hiệu lực, nên hiện chưa ai xin được mức thuế ưu đãi theo hiệp định này. Hãy hỏi kế toán cho trường hợp của bạn.'],
      ['Sao phải giữ lại 5%?', 'Để có tiền hoàn cho người mua và trả chargeback đến muộn, có khi vài tuần sau khi bán. Sau 60 ngày, phần chưa dùng tới được trả cho bạn ở kỳ trả tiền kế tiếp.'],
      ['Khách được hoàn tiền thế nào?', 'SaaS được hoàn trong 14 ngày. Credit AI đã dùng không hoàn, credit chưa dùng hoàn trong 14 ngày. Luật bảo vệ người tiêu dùng ở nơi khách sống, ví dụ quyền rút lại 14 ngày ở EU và Anh, luôn được ưu tiên.'],
      ['Đăng ký rồi có bị ràng buộc gì không?', 'Không. Bạn không trả tiền, không ký gì, và Lemon Squeezy của bạn vẫn y nguyên. Ô “dự định chuyển” chỉ giúp tụi mình biết nên làm gì trước.'],
    ],
  },
  form: {
    h: 'Vào danh sách chờ',
    p: 'Mất chừng một phút. Bạn ghi càng sát, tụi mình càng biết nên làm phần nào trước.',
    req: 'Bắt buộc, trừ những ô ghi “không bắt buộc”.', opt: 'không bắt buộc', pick: 'Chọn một',
    email: 'Email', url: 'Link sản phẩm', urlHint: 'Trang web, landing page hoặc app store đều được.',
    country: 'Ngân hàng của bạn ở đâu', countryHint: 'Ở Việt Nam, Mochi dự định trả USD vào tài khoản USD.', provider: 'Đang thu tiền qua', gmv: 'Doanh thu mỗi tháng (USD)',
    subs: 'Số subscription đang chạy', date: 'Ngày muốn chuyển', dateHint: 'Ước chừng cũng được.',
    countries: [['VN', 'Việt Nam'], ['ID', 'Indonesia'], ['IN', 'Ấn Độ'], ['PH', 'Philippines'], ['TH', 'Thái Lan'], ['MY', 'Malaysia'], ['SG', 'Singapore'], ['TW', 'Đài Loan'], ['HK', 'Hồng Kông'], ['KR', 'Hàn Quốc'], ['JP', 'Nhật Bản'], ['OTHER', 'Nơi khác']],
    providers: [['lemon_squeezy', 'Lemon Squeezy'], ['dodo', 'Dodo Payments'], ['creem', 'Creem'], ['paddle', 'Paddle'], ['polar', 'Polar'], ['gumroad', 'Gumroad'], ['stripe', 'Stripe'], ['paypal', 'PayPal'], ['other', 'Bên khác'], ['none', 'Chưa thu tiền']],
    bands: [['0', 'Chưa có doanh thu'], ['1-999', 'Dưới $1,000'], ['1000-4999', '$1,000 đến $4,999'], ['5000-9999', '$5,000 đến $9,999'], ['10000-49999', '$10,000 đến $49,999'], ['50000+', 'Từ $50,000']],
    intent: 'Tôi dự định chuyển doanh thu này sang Mochi khi Mochi chạy. Đây không phải cam kết.',
    consent: 'Tôi đồng ý để Mochi Payments Inc. lưu thông tin trong form này và email cho tôi về việc ra mắt và chuyển đổi. Tôi có thể rút lại bất cứ lúc nào.',
    privacy: 'Tụi mình làm gì với thông tin này',
    privacyText: `Mochi Payments Inc. (Delaware, Mỹ) dùng thông tin này để liên hệ với bạn và quyết định làm gì trước. Dữ liệu được lưu trên Cloudflare, có thể nằm ngoài Việt Nam. Tụi mình không bán, và không dùng cho quảng cáo. Muốn xem, sửa hoặc xóa, email <a href="mailto:${MAIL}">${MAIL}</a>.`,
    submit: 'Vào danh sách chờ', sending: 'Đang gửi…',
    nojs: `Form này cần JavaScript để gửi. Bạn có thể bật JavaScript, hoặc email các thông tin trên tới <a href="mailto:${MAIL}">${MAIL}</a>.`,
    errors: {
      email: 'Nhập email đúng dạng ten@congty.com.', product_url: 'Nhập link sản phẩm, ví dụ myapp.com.', country: 'Chọn nơi mở tài khoản ngân hàng của bạn.', provider: 'Chọn bên bạn đang dùng, hoặc “Chưa thu tiền”.', gmv_band: 'Chọn mức doanh thu gần nhất.', active_subscribers: 'Nhập một số nguyên từ 0 đến 1,000,000.', target_date: 'Chọn một ngày từ hôm nay đến hết năm 2028.', consent: 'Cần bạn đồng ý thì tụi mình mới được lưu thông tin và email cho bạn.',
      summary: (n) => `Còn ${n} chỗ cần sửa.`,
      config: `Chưa gửi được: form chưa nối với máy chủ. Thông tin của bạn chưa được lưu ở đâu cả. Hãy email <a href="mailto:${MAIL}">${MAIL}</a>.`,
      network: 'Chưa gửi được: không kết nối được máy chủ. Thông tin vẫn còn trong form, kiểm tra mạng rồi bấm gửi lại.',
      rate: 'Chưa gửi được: có quá nhiều lượt gửi từ mạng của bạn. Đợi một phút rồi bấm gửi lại.',
      captcha: 'Chưa gửi được: bước kiểm tra chống bot chưa xong. Làm xong bước đó rồi bấm gửi lại.',
      server: `Chưa gửi được: máy chủ gặp lỗi và chưa lưu thông tin. Bấm gửi lại sau ít phút, hoặc email <a href="mailto:${MAIL}">${MAIL}</a>.`,
    },
    done: {
      h: 'Bạn đã vào danh sách chờ', p: 'Đã lưu đăng ký cho', next: 'Trong lúc chờ, nếu bạn đang dùng Lemon Squeezy:',
      list: ['Xuất đơn hàng, khách hàng và subscription về máy.', 'Cân nhắc tắt PayPal ở checkout, vì subscription PayPal không chuyển đi đâu được.', 'Nếu tới 15/1/2027 chưa có email xác nhận từ tụi mình, bắt đầu chuyển sang một bên đang chạy.'],
    },
  },
  foot: {
    legal: 'Mochi Payments Inc. là công ty ở Delaware, Mỹ, đang trong giai đoạn trước khi ra mắt. Mochi chưa xử lý thanh toán, không phải ngân hàng và không giữ tiền gửi. Phí và tính năng trên trang này là kế hoạch, có thể đổi trước khi ra mắt. Điều khoản ràng buộc chỉ nằm trong hợp đồng bạn ký.',
    marks: 'Lemon Squeezy, Stripe, Dodo Payments, Creem, Polar, Paddle và các tên khác thuộc về chủ sở hữu của chúng. Mochi không liên kết với các bên này và không được họ bảo trợ. Trang này không phải tư vấn thuế hay pháp lý.',
    kiba: 'Kiba Shield là sản phẩm của Mochi Payments Inc.', copy: '© 2026 Mochi Payments Inc.',
  },
  email: {
    subject: 'Bạn đã vào danh sách chờ Mochi',
    preview: 'Mochi chưa chạy. Đây là việc nên làm với Lemon Squeezy trong lúc chờ.',
    body: `Chào bạn,

Tụi mình đã nhận đăng ký cho {{product_url}}.

Nói trước cho rõ: Mochi chưa chạy, và bạn chưa thể nhận thanh toán qua tụi mình. Khi có đủ hợp đồng với ngân hàng thanh toán, kho giữ thẻ đạt chuẩn PCI, đăng ký thuế, và Lemon Squeezy chấp nhận Mochi là nơi nhận dữ liệu thẻ, tụi mình sẽ báo bạn từng mục.

Nếu ngân hàng của bạn ở Việt Nam: tụi mình dự định trả USD vào tài khoản USD của bạn, không trả VND. Ngân hàng có thu phí chuyển tiền, mức phí tùy ngân hàng. Bạn hỏi trước ngân hàng về tài khoản USD và giấy tờ cần có nhé. Nếu bạn bán với tư cách cá nhân, tụi mình còn đang kiểm tra quy định và sẽ báo khi rõ.

Nếu bạn đang dùng Lemon Squeezy, làm ba việc này trước:

1. Xuất đơn hàng, khách hàng và subscription về máy.
2. Cân nhắc tắt PayPal ở checkout. Subscription PayPal không chuyển sang bên nào được.
3. Ghi lịch ngày 15/1/2027. Nếu tới hôm đó tụi mình chưa email xác nhận nhận được dữ liệu thẻ, hãy bắt đầu chuyển sang một bên đang chạy. Lemon Squeezy dừng hẳn ngày 31/3/2027 và không gia hạn.

Cho tụi mình hỏi một câu: điều gì làm bạn bực nhất khi nhận tiền bán hàng từ nước ngoài? Trả lời thẳng email này là được.

Đội Mochi

Bạn nhận email này vì đã đăng ký ở mochipayments.com. Rút đăng ký và xóa thông tin: {{unsubscribe_url}}
Mochi Payments Inc., {{postal_address}}`,
  },
};

export const en = {
  lang: 'en', other: { label: 'Tiếng Việt', short: 'VI' },
  meta: {
    title: 'Mochi Payments: sell software worldwide, fees stated up front',
    desc: 'Lemon Squeezy stops processing payments on March 31, 2027. Mochi is building a merchant of record for developers in Vietnam and Asia, at 4.5% + $0.40. Not live yet; the waitlist is open.',
    ogTitle: 'Sell everywhere, fees stated up front',
    ogDesc: 'A merchant of record for developers in Vietnam and Asia who have to leave Lemon Squeezy by March 31, 2027. The waitlist is open.',
    ogAlt: 'A mochi sliced to match the money in one $30 sale: $26.75 is sent to you, before bank fees.',
  },
  skip: 'Skip to main content', cta: 'Join the waitlist', langNav: 'Language',
  hero: {
    h: 'Sell everywhere, fees stated up front',
    sub: 'Lemon Squeezy stops processing payments on March 31, 2027, and Stripe Managed Payments doesn’t accept sellers based in Vietnam. Mochi will be the seller on record, handle tax where your buyers live, and send US dollars to your USD account at a Vietnamese bank.',
    status: 'Mochi isn’t live. We’re building it and taking sign-ups now.',
    fig: 'One $30 sale, sliced to scale',
    inside: 'before bank fees',
    legend: [['Mochi fee', 'fee'], ['Held 60 days, then paid to you', 'reserve'], ['Sent to you, before bank fees', 'now']],
    more: 'See how it adds up',
  },
  deadline: {
    h: 'On March 31, renewals stop too',
    days: (n) => n > 1 ? `${n} days left` : n === 1 ? '1 day left' : n === 0 ? 'Today is the last day' : 'Lemon Squeezy has stopped processing payments',
    static: 'Deadline: March 31, 2027',
    p: `Lemon Squeezy has said there will be ${a('lsFaq', 'no extensions')}. It tells sellers to ${a('lsMigration', 'start moving by mid-January 2027 at the latest')}, because the whole process can take up to 8 weeks.`,
    marks: [['Nov 16, 2026', 'Closed to new sign-ups'], ['Mid-January 2027', 'Latest recommended start'], ['March 31, 2027', 'All transactions stop, renewals included']],
    today: 'Today',
  },
  gap: {
    h: 'Stripe Managed Payments leaves most of us out',
    p: `This is where Lemon Squeezy is pointing its sellers. In Asia Pacific, Stripe ${a('stripeElig', 'only accepts businesses')} in Australia, Hong Kong, Japan and Singapore.`,
    outLabel: 'Not on the list', out: ['Vietnam', 'Indonesia', 'India', 'Philippines', 'Thailand', 'Malaysia'],
    p2: `Lemon Squeezy suggests two ways out: ${a('lsFaq', 'form a company in a supported country')}, or move to another provider. If you move, Mochi isn’t your only choice. ${a('dodoCountries', 'Dodo Payments')}, ${a('creemCountries', 'Creem')} and ${a('polarCountries', 'Polar')} all list Vietnam as a supported seller country, and all three are live today.`,
  },
  how: {
    h: 'How Mochi will work',
    steps: [
      ['Copy your store', 'Paste your Lemon Squeezy API key. Mochi reads your products, variants, discount codes and customers, and shows you everything before creating it.'],
      ['Mochi is the seller', 'Buyers purchase from Mochi Payments Inc. We calculate and pay VAT, GST and sales tax where we’re registered, and handle refunds and chargebacks.'],
      ['You’re paid in US dollars', 'We send payouts on the 10th of each month, from $50, covering sales that settled at least 7 days earlier. If US banks are closed that day, we send on the next business day. Anything newer goes in the next month’s payout. In Vietnam, the money goes to your USD account at a Vietnamese bank. IDR and INR payouts are planned, subject to our provider and local rules.'],
    ],
    note: 'Before the first sale we need four things, and none of them is certain: a contract with an acquiring bank, a card vault that meets PCI DSS Level 1, tax registrations in the markets we open, and Lemon Squeezy’s agreement to send card data to Mochi. We’ll email the waitlist as each one is done.',
  },
  moves: {
    h: 'What moves, and what doesn’t',
    p: 'Card rules and Lemon Squeezy decide most of this, so expect much the same list with any provider.',
    groups: [
      ['Moves with your API key', [['Products, variants, discount codes, customers', 'Mochi’s importer handles these.']]],
      ['Moves, but you have to ask', [['Subscriptions paid by card', `You submit a form under ${a('lsMigration', 'Settings > Migration')} in Lemon Squeezy. Card data goes straight to a company that ${a('stripeExport', 'meets PCI DSS Level 1')}. It never passes through the API key or through you.`]]],
      ['Your customer signs up again', [
        ['Subscriptions paid by PayPal', `They ${a('dodoMove', 'can’t move to any provider')}. Lemon Squeezy suggests considering turning PayPal off at checkout now.`],
        ['Apple Pay and Google Pay', `Customers ${a('dodoMove', 'have to add their card again')}.`],
        ['Cash App Pay', `Can ${a('lsMigration', 'only move to Stripe Managed Payments')}.`],
        ['Cards issued in India', `India’s stored-card rules ${a('dodoMove', 'don’t allow a transfer')}.`],
      ]],
      ['Stays at Lemon Squeezy', [['Payment history', 'Export your orders, customers and subscriptions before March 31, 2027.']]],
    ],
  },
  price: {
    h: '4.5% + $0.40, counted to the last cent',
    p: 'Enter your price. The held part is still your money; it just arrives later. Banks also charge for the transfer. That amount depends on the bank, so it isn’t in the table.',
    fPrice: 'Your price before tax (USD)', fTax: 'Buyer’s tax',
    taxes: [['0', 'No tax'], ['1000', '10%'], ['1900', '19% (Germany)'], ['2000', '20% (UK)']],
    fFx: 'Get paid in', fx: [['0', 'USD (no conversion fee)'], ['100', 'IDR or INR, planned (1.0%)'], ['80', 'IDR or INR, planned (0.8%)']],
    caption: 'Where the money from one sale goes',
    rows: { total: 'Buyer pays', tax: 'Tax Mochi pays for you', fee: 'Mochi fee: 4.5% of the total + $0.40', reserve: 'Held back, 5% for 60 days', fx: 'Conversion by Mochi', now: 'Sent to you at the next payout', later: 'Sent at the next payout after 60 days', received: 'Total, before bank fees', cost: 'What you pay Mochi' },
    bad: 'Enter a price from $1 to $10,000.',
    notes: [
      'The fee is charged on everything the buyer pays, tax included, and isn’t returned on a refund or chargeback.',
      'On USD payouts Mochi converts nothing and takes no spread. If you sell the dollars for VND, your bank applies its own rate.',
      'International USD transfers cost money. The sending bank, a bank in between and your own bank can each charge, and the amount depends on the bank. The smaller the transfer, the bigger the share fees take, so ask your bank first.',
      'IDR and INR payouts are only planned. If they launch, conversion is the mid-market rate plus 1.0%, or 0.8% if we paid you $10,000 or more last month.',
      'The usual hold is 5% for 60 days. Higher-risk accounts can go up to 10% for 90 days.',
      'Each chargeback costs $15, whether you win or lose.',
      'Real payouts are rounded per payout, so they can differ by a few cents.',
    ],
  },
  cmp: {
    h: 'How the fees compare', asof: 'Public prices, checked on December 24, 2026. The example is a $30 sale with no tax, before payout costs. Check each provider’s page before you decide.',
    head: ['', 'Selling fee', 'One-off, US card', 'Subscription, non-US card', 'Payout and conversion', 'Sellers in Vietnam'],
    rows: [
      ['Mochi', 'Not live', '4.5% + $0.40', '$1.75', '$1.75', 'Paid in USD, no conversion by Mochi. Transfer fees depend on the bank. 5% held for 60 days.', 'Planned'],
      ['Creem', '', a('creem', '3.9% + $0.40'), '$1.57', '$1.57', a('creemCountries', '7 EUR/USD or 1% per payout, whichever is higher'), a('creemCountries', 'Yes')],
      ['Dodo Payments', '', a('dodo', '4% + $0.40, plus 1.5% outside the US, plus 0.5% on subscriptions'), '$1.60', '$2.20', a('dodo', '$5 on payouts under $1,000. Conversion rate not stated.'), a('dodoCountries', 'Yes')],
      ['Polar', 'Starter plan', a('polar', '5% + $0.50, plus 1.5% on non-US cards'), '$2.00', '$2.45', a('polarPayout', 'Stripe’s fees: $2 per month with a payout, 0.25% + $0.25 per payout, 1% conversion outside the EU'), a('polarCountries', 'Yes')],
      ['Paddle', '', a('paddle', '5% + $0.50'), '$2.00', '$2.00', a('paddlePayout', 'Up to 1.5% conversion'), a('paddleCountries', 'Not on its excluded list')],
      ['Stripe Managed Payments', '', `${a('stripeFee', '3.5% on top of card processing')}, for example ${a('stripePricing', '2.9% + $0.30 in the US')}`, '$2.22', 'From $2.43, before international card fees', 'Depends on your Stripe account', a('stripeElig', 'No')],
    ],
    note: `To be plain: Creem’s selling fee is lower than ours, and Dodo is cheaper on one-off sales to US cards. Sellers moving from Lemon Squeezy to Stripe ${a('lsMigration', 'pay 1.5% instead of 3.5% through December 1, 2027')}. If the lowest fee is all you need, run your own numbers through each one.`,
  },
  kiba: {
    h: 'Kiba Shield guards the checkout',
    ps: [
      'Kiba Shield is the fraud engine we’re building ourselves. It will score every payment before the card is charged, then let it through, ask the buyer’s bank for an extra check, or block it.',
      'When Mochi is the seller on record, every seller’s chargebacks land in the same place. One store hit by stolen cards can cause trouble for everyone. So we’ll review sellers before they start, and we may raise the hold or pause an account when chargebacks pass the limit in the contract.',
      'Kiba hasn’t run on real payments yet, so we have no results to show you.',
    ],
  },
  ai: {
    h: 'Sell AI credits, charge per request',
    p: 'Customers buy credits up front. Each model call is taken from the wallet exactly once, even if your app sends the same request twice. When credits run low the wallet tops itself up, if the customer has turned that on.',
    demo: 'A sample wallet that runs on this page', balance: 'Credits left', run: 'Run a request (120 credits)', auto: 'Add 1,000 credits when below 200', reset: 'Start over',
    log: { start: 'Customer adds 1,000 credits', use: '120 credits used', top: '1,000 credits added automatically', no: 'Refused: not enough credits, wallet unchanged' },
    foot: 'Unused credits are refundable for 14 days. Used credits aren’t, unless consumer law where the buyer lives says otherwise.',
    nojs: 'Example: the wallet holds 1,000 credits, one request costs 120, and 880 are left.',
  },
  faq: {
    h: 'Straight answers',
    items: [
      ['Are you live yet?', 'No. You can’t take payments through Mochi today. This page is how we find out who needs it, what they need and when.'],
      ['What if you miss March 31?', 'It could happen. If you haven’t had an email from us by January 15, 2027 confirming that we can receive card data from Lemon Squeezy, start moving to a provider that’s already live. Don’t let your renewals depend on our promise.'],
      ['Should I wait for you?', 'If you have subscriptions renewing every month, no. Move to a live provider first and switch to Mochi later if it’s worth it. If you’re about to launch something new, or have no recurring revenue yet, leaving your email is enough.'],
      ['How is Mochi different from Dodo, Creem, Polar or Paddle?', 'We want to do three things well: support and tax paperwork in Vietnamese, a built-in AI credit wallet, and showing the full cost of a sale, including the hold and the bank fees we don’t control. We’re not the only ones who pay sellers in Vietnam, and Creem’s fee is lower. The others also have one big advantage: they’re already running.'],
      ['What is a merchant of record?', 'It’s the company that is legally the seller. The buyer purchases from Mochi, and Mochi buys the right to resell from you. That makes Mochi responsible for calculating and paying sales taxes, while you receive a payout and a statement.'],
      ['Do I need a US company?', 'We’re designing it so you don’t. You’d sign up as an individual or a local company, verify your identity, and fill in a US tax form: W-8BEN for individuals, W-8BEN-E for companies outside the US. How we can pay individuals in Vietnam is still being checked.'],
      ['Why not pay in VND?', `Foreign exchange rules. In ${a('sbv', 'an answer published in the Government’s online newspaper on November 25, 2026')} (in Vietnamese), the State Bank of Vietnam said a company that exports services must move all its foreign currency income into a foreign currency account at an authorized bank in Vietnam. Bringing it home in VND through a payment intermediary doesn’t comply. So we plan to send dollars to your USD account, and you sell them to your bank when you need VND. That answer covers companies. We’re still checking the position for individuals, so we’re not promising anything there yet. Ask your bank early which documents it needs.`],
      ['What about income tax in Vietnam?', 'You still file and pay your own. Mochi only handles tax on the sale in the buyer’s country. The US-Vietnam tax treaty signed in 2015 isn’t in force, so nobody can claim its reduced rates yet. Ask an accountant about your situation.'],
      ['Why hold back 5%?', 'To cover refunds and chargebacks that arrive late, sometimes weeks after the sale. After 60 days, whatever hasn’t been used goes out with your next payout.'],
      ['How do refunds work for my customers?', 'SaaS purchases can be refunded within 14 days. Used AI credits can’t be; unused credits can, within 14 days. Consumer law where the buyer lives always comes first, including the 14-day right of withdrawal in the EU and UK.'],
      ['Does signing up commit me to anything?', 'No. You pay nothing, sign nothing, and your Lemon Squeezy store stays as it is. The “I plan to move” box only helps us decide what to build first.'],
    ],
  },
  form: {
    h: 'Join the waitlist',
    p: 'It takes about a minute. The closer your answers are, the better we can decide what to build first.',
    req: 'Required, except where marked optional.', opt: 'optional', pick: 'Choose one',
    email: 'Email', url: 'Product link', urlHint: 'A website, landing page or app store page all work.',
    country: 'Where your bank is', countryHint: 'In Vietnam, we plan to pay USD into a USD account.', provider: 'You take payments with', gmv: 'Monthly sales (USD)',
    subs: 'Active subscriptions', date: 'When you want to move', dateHint: 'A rough date is fine.',
    countries: [['VN', 'Vietnam'], ['ID', 'Indonesia'], ['IN', 'India'], ['PH', 'Philippines'], ['TH', 'Thailand'], ['MY', 'Malaysia'], ['SG', 'Singapore'], ['TW', 'Taiwan'], ['HK', 'Hong Kong'], ['KR', 'South Korea'], ['JP', 'Japan'], ['OTHER', 'Somewhere else']],
    providers: [['lemon_squeezy', 'Lemon Squeezy'], ['dodo', 'Dodo Payments'], ['creem', 'Creem'], ['paddle', 'Paddle'], ['polar', 'Polar'], ['gumroad', 'Gumroad'], ['stripe', 'Stripe'], ['paypal', 'PayPal'], ['other', 'Someone else'], ['none', 'Not taking payments yet']],
    bands: [['0', 'No revenue yet'], ['1-999', 'Under $1,000'], ['1000-4999', '$1,000 to $4,999'], ['5000-9999', '$5,000 to $9,999'], ['10000-49999', '$10,000 to $49,999'], ['50000+', '$50,000 or more']],
    intent: 'I plan to move these sales to Mochi once it’s live. This isn’t a commitment.',
    consent: 'I agree that Mochi Payments Inc. may store the details in this form and email me about the launch and moving over. I can withdraw at any time.',
    privacy: 'What we do with this information',
    privacyText: `Mochi Payments Inc. (Delaware, US) uses these details to contact you and decide what to build first. They’re stored on Cloudflare, possibly outside your country. We don’t sell them or use them for ads. To see, correct or delete them, email <a href="mailto:${MAIL}">${MAIL}</a>.`,
    submit: 'Join the waitlist', sending: 'Sending…',
    nojs: `This form needs JavaScript to send. You can turn JavaScript on, or email the details above to <a href="mailto:${MAIL}">${MAIL}</a>.`,
    errors: {
      email: 'Enter an email like name@company.com.', product_url: 'Enter a product link, such as myapp.com.', country: 'Choose where your bank account is.', provider: 'Choose who you use now, or “Not taking payments yet”.', gmv_band: 'Choose the closest range.', active_subscribers: 'Enter a whole number from 0 to 1,000,000.', target_date: 'Choose a date from today to the end of 2028.', consent: 'We need your agreement before we can store your details and email you.',
      summary: (n) => n === 1 ? '1 answer needs fixing.' : `${n} answers need fixing.`,
      config: `Not sent: this form isn’t connected to a server yet. Your details haven’t been saved anywhere. Please email <a href="mailto:${MAIL}">${MAIL}</a>.`,
      network: 'Not sent: we couldn’t reach the server. Your answers are still in the form. Check your connection and send it again.',
      rate: 'Not sent: too many tries from your network. Wait a minute and send it again.',
      captcha: 'Not sent: the bot check isn’t finished. Complete it and send again.',
      server: `Not sent: the server had an error and didn’t save your details. Try again in a few minutes, or email <a href="mailto:${MAIL}">${MAIL}</a>.`,
    },
    done: {
      h: 'You’re on the waitlist', p: 'Saved for', next: 'While you wait, if you use Lemon Squeezy:',
      list: ['Export your orders, customers and subscriptions.', 'Consider turning PayPal off at checkout. PayPal subscriptions can’t move anywhere.', 'If we haven’t emailed a confirmation by January 15, 2027, start moving to a provider that’s already live.'],
    },
  },
  foot: {
    legal: 'Mochi Payments Inc. is a Delaware company and hasn’t launched yet. Mochi doesn’t process payments today, isn’t a bank and doesn’t hold deposits. The fees and features on this page are plans and may change before launch. Only the contract you sign is binding.',
    marks: 'Lemon Squeezy, Stripe, Dodo Payments, Creem, Polar, Paddle and other names belong to their owners. Mochi isn’t affiliated with or endorsed by any of them. Nothing here is tax or legal advice.',
    kiba: 'Kiba Shield is a product of Mochi Payments Inc.', copy: '© 2026 Mochi Payments Inc.',
  },
  email: {
    subject: 'You’re on the Mochi waitlist',
    preview: 'Mochi isn’t live yet. Here’s what to do about Lemon Squeezy meanwhile.',
    body: `Hi,

We have your sign-up for {{product_url}}.

First, to be clear: Mochi isn’t live, and you can’t take payments through us yet. We still need a contract with an acquiring bank, a PCI-compliant card vault, tax registrations, and Lemon Squeezy’s agreement to send card data to Mochi. We’ll tell you as each one is done.

If your bank is in Vietnam: we plan to pay US dollars into your USD account, not VND. Banks charge for the transfer, and the amount depends on the bank. Ask yours now about a USD account and the documents it needs. If you sell as an individual, we’re still checking the rules and will tell you when we know.

If you use Lemon Squeezy, do these three things now:

1. Export your orders, customers and subscriptions.
2. Consider turning PayPal off at checkout. PayPal subscriptions can’t move to any provider.
3. Put January 15, 2027 in your calendar. If we haven’t confirmed by then that we can receive card data, start moving to a provider that’s already live. Lemon Squeezy stops for good on March 31, 2027, with no extensions.

One question for you: what annoys you most about getting paid for sales abroad? Just reply to this email.

The Mochi team

You’re getting this because you signed up at mochipayments.com. Withdraw and delete your details: {{unsubscribe_url}}
Mochi Payments Inc., {{postal_address}}`,
  },
};
