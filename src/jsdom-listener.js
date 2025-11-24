import { gotScraping, Session, log, sleep } from 'crawlee';
// eslint-disable-next-line import/no-extraneous-dependencies
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom';

// for localhost to ensure that fetched resources are from CDN, if not add proxy
class CustomResourceLoader extends ResourceLoader {
    fetch(url, options) {
        // Override the contents of this script to do something unusual.
        if (['.css', '.pnf'].find((x) => url.includes(x))) {
            return Promise.resolve(Buffer.from(''));
        }
        return super.fetch(url, options);
    }
}

const getApiUrlWithVerificationToken = async (body, url) => {
    log.info(`Getting API session`);
    const virtualConsole = new VirtualConsole();
    const { window } = new JSDOM(body, {
        url,
        contentType: 'text/html',
        runScripts: 'dangerously',
        resources: 'usable' || new CustomResourceLoader(),
        pretendToBeVisual: false,
        virtualConsole,
    });
    virtualConsole.on('error', () => {
        // ignore errors cause by fake XMLHttpRequest
    });
    // might need stubs for custom resources https://github.com/apify/crawlee/blob/f35b80501d1f926935fb75a875009a2cfabd31d5/packages/jsdom-crawler/src/internals/jsdom-crawler.ts#L232

    const apiHeaderKeys = ['anonymous-user-id', 'timestamp', 'user-sign'];
    const apiValues = {};
    let retries = 10;
    let allHeadersCaptured = false;
    // api calls made outside of fetch, hack below is to get URL without actual call
    window.XMLHttpRequest.prototype.setRequestHeader = (name, value) => {
        if (apiHeaderKeys.includes(name)) {
            apiValues[name] = value;
            log.debug(`Captured header: ${name}`);
        }
        if (Object.keys(apiValues).length === apiHeaderKeys.length) {
            allHeadersCaptured = true;
            retries = 0;
        }
    };
    window.XMLHttpRequest.prototype.open = (method, urlToOpen) => {
        if (['static', 'scontent'].find((x) => urlToOpen.startsWith(`https://${x}`))) {
        }
        log.debug('urlToOpen', urlToOpen);
    };
    do {
        await sleep(4000);
        retries--;
        if (allHeadersCaptured) {
            break;
        }
    } while (retries > 0);

    await window.close();
    
    // Validate that all required headers were captured
    const missingHeaders = apiHeaderKeys.filter(key => !apiValues[key]);
    if (missingHeaders.length > 0) {
        log.warning(`Missing headers: ${missingHeaders.join(', ')}. Captured: ${Object.keys(apiValues).join(', ')}`);
    }
    
    return apiValues;
};

export const createSessionFunction = async (sessionPool, proxyConfiguration) => {
    // Check if proxyConfiguration exists before calling newUrl
    const proxyUrl = proxyConfiguration ? await proxyConfiguration.newUrl(Math.random().toString()) : undefined;
    const url = 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pad/en';
    // need url with data to generate token
    const response = await gotScraping({ url, proxyUrl });
    const headers = await getApiUrlWithVerificationToken(response.body.toString(), url);
    if (!headers || Object.keys(headers).length < 3) {
        throw new Error(`Token generation blocked`);
    }
    
    // Add standard browser headers to match real browser requests
    const enhancedHeaders = {
        ...headers,
        'accept': 'application/json, text/plain, */*',
        'accept-language': 'en-US,en;q=0.9',
        'lang': 'en',
        'referer': 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/mobile/en',
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
    };
    
    log.info(`Generated API verification headers`, Object.keys(enhancedHeaders));
    return new Session({
        userData: {
            headers: enhancedHeaders,
        },
        sessionPool,
    });
};

export const createStartUrls = (input) => {
    const {
        days = '7',
        country = '',
        resultsLimit = 100,
        industry = '',
        isNewToTop100,
    } = input;

    const filterBy = isNewToTop100 ? 'new_on_board' : '';
    return [{
        url: `https://ads.tiktok.com/creative_radar_api/v1/popular_trend/hashtag/list?page=1&limit=50&period=${days}&country_code=${country}&filter_by=${filterBy}&sort_by=popular&industry_id=${industry}`,
        headers: {
           // required headers
        },
        userData: { resultsLimit },
    }];
};