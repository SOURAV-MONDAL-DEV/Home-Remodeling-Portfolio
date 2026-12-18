/* ==========================================================================
   Main JavaScript - Home Remodeling Video Editor Portfolio
   ========================================================================== */

(function() {
  'use strict';

  // ==========================================================================
  // Utility Functions
  // ==========================================================================
  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));

  const debounce = (fn, delay) => {
    let timeoutId;
    return (...args) => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => fn(...args), delay);
    };
  };

  const throttle = (fn, limit) => {
    let inThrottle;
    return (...args) => {
      if (!inThrottle) {
        fn(...args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  };

  // ==========================================================================
  // Custom Circular Cursor (Reference: Editing Portfolio v1)
  // ==========================================================================
  const cursor = $('#cursor');
  const cursorDot = $('#cursor-dot');
  let mouseX = 0;
  let mouseY = 0;
  let cursorX = 0;
  let cursorY = 0;

  const isTouchDevice = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

  if (!isTouchDevice) {
    window.addEventListener("mousemove", (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    });

    function animateCursor() {
      cursorX += (mouseX - cursorX) * 0.18;
      cursorY += (mouseY - cursorY) * 0.18;
      cursor.style.transform = `translate(${cursorX - 20}px, ${cursorY - 20}px)`;
      requestAnimationFrame(animateCursor);
    }
    animateCursor();
  } else {
    cursor.style.display = "none";
  }

  // ==========================================================================
  // YouTube URL Parser
  // ==========================================================================
  function extractYouTubeId(url) {
    if (!url) return null;
    
    // Handle various YouTube URL formats
    const patterns = [
      /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
      /youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/,
      /youtu\.be\/([a-zA-Z0-9_-]{11})/,
      /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    ];
    
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    
    return null;
  }

  function buildThumbnailUrl(videoId) {
    // Try maxresdefault first, then fall back through the chain
    // We'll handle fallback via onerror in the img element
    return `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
  }

  function buildEmbedUrl(videoId, params = {}) {
    const defaultParams = {
      autoplay: 0,
      mute: 1,
      controls: 0,
      modestbranding: 1,
      rel: 0,
      showinfo: 0,
      playsinline: 1,
      iv_load_policy: 3,
      disablekb: 1,
      fs: 0,
      enablejsapi: 1,
      origin: window.location.origin,
      ...params
    };
    
    const query = new URLSearchParams(defaultParams).toString();
    return `https://www.youtube-nocookie.com/embed/${videoId}?${query}`;
  }

  // Thumbnail fallback chain
  const THUMBNAIL_FALLBACKS = [
    'maxresdefault.jpg',
    'sddefault.jpg',
    'hqdefault.jpg',
    'mqdefault.jpg',
    'default.jpg'
  ];

  function handleThumbnailError(img, videoId, index = 0) {
    if (index < THUMBNAIL_FALLBACKS.length - 1) {
      img.src = `https://img.youtube.com/vi/${videoId}/${THUMBNAIL_FALLBACKS[index + 1]}`;
    }
  }

  // Make thumbnail error handler globally accessible for onerror attribute
  window.handleThumbnailError = handleThumbnailError;

  // ==========================================================================
  // YouTube Player API Manager
  // ==========================================================================
  class YouTubeAPI {
    constructor() {
      this.ready = false;
      this.loading = false;
      this.callbacks = [];
    }

    load() {
      if (this.ready) {
        return Promise.resolve();
      }
      
      if (this.loading) {
        return new Promise(resolve => this.callbacks.push(resolve));
      }
      
      this.loading = true;
      
      return new Promise((resolve) => {
        // Check if already loaded
        if (window.YT && window.YT.Player) {
          this.ready = true;
          this.loading = false;
          this.callbacks.forEach(cb => cb());
          this.callbacks = [];
          resolve();
          return;
        }
        
        // Set up callback
        window.onYouTubeIframeAPIReady = () => {
          this.ready = true;
          this.loading = false;
          this.callbacks.forEach(cb => cb());
          this.callbacks = [];
          resolve();
        };
        
        // Load script
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        document.head.appendChild(script);
        
        // Fallback timeout
        setTimeout(() => {
          if (!this.ready) {
            this.loading = false;
            console.warn('YouTube API load timeout');
            this.callbacks.forEach(cb => cb());
            this.callbacks = [];
            resolve();
          }
        }, 10000);
      });
    }

    onReady(callback) {
      if (this.ready) {
        callback();
      } else {
        this.callbacks.push(callback);
      }
    }
  }

  // ==========================================================================
  // YouTube Gallery
  // ==========================================================================
  class YouTubeGallery {
    constructor() {
      this.grid = $('#portfolio-grid');
      this.loadingEl = $('#portfolio-loading');
      this.errorEl = $('#portfolio-error');
      this.retryBtn = $('#portfolio-retry');
      this.modal = $('#video-modal');
      this.modalPlayer = $('#video-modal-player');
      this.modalTitle = $('#video-modal-title');
      this.modalClose = $('.video-modal__close', this.modal);
      this.modalBackdrop = $('.video-modal__backdrop', this.modal);
      
      this.videos = [];
      this.players = new Map(); // card element -> YT.Player
      this.modalPlayerInstance = null;
      this.hoveredCard = null;
      this.isTouchDevice = false;
      this.youtubeAPI = new YouTubeAPI();
      this.prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      
      this.init();
    }

    async init() {
      // Detect touch device
      this.isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      
      // Show loading state
      this.showLoading();
      
      // Load YouTube API early
      this.youtubeAPI.load();
      
      // Fetch data
      await this.fetchData();
      
      // Render gallery
      this.render();
      
      // Initialize event listeners
      this.bindEvents();
      
      // Add scroll animations to cards
      this.addScrollAnimations();
    }

    async fetchData() {
      try {
        const response = await fetch('data.json');
        if (!response.ok) throw new Error('Failed to fetch data');
        const data = await response.json();
        
        // Process videos
        this.videos = (data.selectedWorks || [])
          .map(item => {
            const videoId = extractYouTubeId(item.videoLink);
            if (!videoId) {
              console.warn('Invalid YouTube URL:', item.videoLink);
              return null;
            }
            return {
              title: item.title || 'Untitled',
              videoId,
              videoLink: item.videoLink,
              thumbnail: buildThumbnailUrl(videoId, 'hqdefault'),
              embedUrl: buildEmbedUrl(videoId)
            };
          })
          .filter(Boolean);
          
        if (this.videos.length === 0) {
          throw new Error('No valid videos found');
        }
      } catch (error) {
        console.error('Failed to load portfolio data:', error);
        this.showError();
        throw error;
      }
    }

    showLoading() {
      this.loadingEl.hidden = false;
      this.loadingEl.setAttribute('aria-hidden', 'false');
      this.errorEl.hidden = true;
      this.errorEl.setAttribute('aria-hidden', 'true');
      this.grid.innerHTML = '';
    }

    showError() {
      this.loadingEl.hidden = true;
      this.loadingEl.setAttribute('aria-hidden', 'true');
      this.errorEl.hidden = false;
      this.errorEl.setAttribute('aria-hidden', 'false');
      this.grid.innerHTML = '';
    }

    render() {
      this.loadingEl.hidden = true;
      this.loadingEl.setAttribute('aria-hidden', 'true');
      this.errorEl.hidden = true;
      this.errorEl.setAttribute('aria-hidden', 'true');
      
      this.grid.innerHTML = this.videos.map((video, index) => `
        <article class="portfolio__card" role="listitem" data-video-id="${video.videoId}" data-index="${index}" tabindex="0">
          <div class="portfolio__media">
            <img 
              class="portfolio__thumbnail" 
              src="${buildThumbnailUrl(video.videoId)}" 
              alt=""
              loading="lazy"
              width="360"
              height="640"
              onerror="handleThumbnailError(this, '${video.videoId}', 0)"
            >
            <div class="portfolio__iframe-container"></div>
            <div class="portfolio__overlay" aria-hidden="true"></div>
            <div class="portfolio__play-indicator" aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <polygon points="5,3 19,12 5,21"/>
              </svg>
            </div>
            <h3 class="portfolio__title">${this.escapeHtml(video.title)}</h3>
          </div>
        </article>
      `).join('');
    }

    escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }

    addScrollAnimations() {
      if (this.prefersReducedMotion) return;
      
      const cards = $$('.portfolio__card', this.grid);
      cards.forEach((card, i) => {
        card.setAttribute('data-animate', 'fade-up');
        card.style.setProperty('--delay', `${(i % 3) * 150}ms`);
      });
      
      // Re-observe new elements
      if (window.ScrollAnimationsInstance) {
        cards.forEach(el => window.ScrollAnimationsInstance.observer.observe(el));
      }
    }

    bindEvents() {
      // Retry button
      this.retryBtn?.addEventListener('click', () => this.init());
      
      // Modal close
      this.modalClose?.addEventListener('click', () => this.closeModal());
      this.modalBackdrop?.addEventListener('click', () => this.closeModal());
      
      // Escape key
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !this.modal.hidden) {
          this.closeModal();
        }
      });
      
      // Card events - use event delegation with mouseover/mouseout (which bubble)
      this.grid.addEventListener('mouseover', (e) => this.handleCardMouseEnter(e));
      this.grid.addEventListener('mouseout', (e) => this.handleCardMouseLeave(e));
      this.grid.addEventListener('mousemove', (e) => this.handleCardMouseMove(e));
      this.grid.addEventListener('click', (e) => this.handleCardClick(e));
      this.grid.addEventListener('keydown', (e) => this.handleCardKeydown(e));
      
      // Touch events for mobile
      this.grid.addEventListener('touchstart', (e) => this.handleCardTouchStart(e), { passive: true });
    }

    getCardFromEvent(e) {
      return e.target.closest('.portfolio__card');
    }

    async handleCardMouseEnter(e) {
      if (this.isTouchDevice) return;
      
      const card = this.getCardFromEvent(e);
      if (!card || card === this.hoveredCard) return;
      
      this.hoveredCard = card;
      await this.showHoverPreview(card);
    }

    handleCardMouseLeave(e) {
      if (this.isTouchDevice) return;
      
      const card = this.getCardFromEvent(e);
      if (!card || card !== this.hoveredCard) return;
      
      this.hideHoverPreview(card);
      this.hoveredCard = null;
    }

    handleCardMouseMove(e) {
      // No longer needed with CSS-only tooltip
    }

    handleCardClick(e) {
      const card = this.getCardFromEvent(e);
      if (!card) return;
      
      // Don't open modal if clicking on iframe
      if (e.target.closest('.portfolio__iframe')) return;
      
      this.openModal(card);
    }

    handleCardKeydown(e) {
      if (e.key === 'Enter' || e.key === ' ') {
        const card = this.getCardFromEvent(e);
        if (card) {
          e.preventDefault();
          this.openModal(card);
        }
      }
    }

    handleCardTouchStart(e) {
      // On touch, just ensure we can still click to open modal
      const card = this.getCardFromEvent(e);
      if (card) {
        card.focus();
      }
    }

    async showHoverPreview(card) {
      if (this.prefersReducedMotion) return;
      
      const container = $('.portfolio__iframe-container', card);
      const playIndicator = $('.portfolio__play-indicator', card);
      const videoId = card.dataset.videoId;
      
      if (!container || !videoId) return;
      
      // Wait for YouTube API
      await this.youtubeAPI.load();
      
      // Check if player already exists
      if (!this.players.has(card)) {
        try {
          const player = new YT.Player(container, {
            videoId,
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: 0,
              mute: 1,
              controls: 0,
              modestbranding: 1,
              rel: 0,
              showinfo: 0,
              playsinline: 1,
              iv_load_policy: 3,
              disablekb: 1,
              fs: 0,
              enablejsapi: 1,
              origin: window.location.origin
            },
            events: {
              onReady: (event) => {
                const ytPlayer = event.target;
                ytPlayer.mute();
                try { ytPlayer.playVideo(); } catch (e) {}
              },
              onStateChange: (event) => {
                if (event.data === YT.PlayerState.PLAYING) {
                  container.classList.add('portfolio__iframe--active');
                  playIndicator.style.opacity = '0';
                }
              }
            }
          });
          this.players.set(card, player);
        } catch (error) {
          console.warn('Failed to create hover player:', error);
          // Fallback: use iframe
          container.innerHTML = `
            <iframe 
              src="${buildEmbedUrl(videoId, { autoplay: 1, mute: 1 })}" 
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowfullscreen
              style="width:100%;height:100%;border:none;"
            ></iframe>
          `;
          container.classList.add('portfolio__iframe--active');
        }
      } else {
        const player = this.players.get(card);
        if (player && typeof player.mute === 'function') {
          player.mute();
        }
        if (player && typeof player.playVideo === 'function') {
          try { player.playVideo(); } catch (e) {}
        }
        container.classList.add('portfolio__iframe--active');
        playIndicator.style.opacity = '0';
      }
    }

    hideHoverPreview(card) {
      const container = $('.portfolio__iframe-container', card);
      const playIndicator = $('.portfolio__play-indicator', card);
      const player = this.players.get(card);
      
      if (player) {
        try {
          player.pauseVideo();
        } catch (error) {
          // Ignore
        }
      }
      
      if (container) {
        container.classList.remove('portfolio__iframe--active');
      }
      
      if (playIndicator) {
        playIndicator.style.opacity = '';
      }
    }



    async openModal(card) {
      const videoId = card.dataset.videoId;
      const title = card.querySelector('.portfolio__title')?.textContent || '';
      
      if (!videoId) return;
      
      // Stop any hover preview
      if (this.hoveredCard) {
        this.hideHoverPreview(this.hoveredCard);
        this.hoveredCard = null;
      }
      
      // Set title
      this.modalTitle.textContent = title;
      
      // Show modal
      this.modal.hidden = false;
      document.body.style.overflow = 'hidden';
      
      // Focus close button for accessibility
      this.modalClose?.focus();
      
      // Wait for YouTube API
      await this.youtubeAPI.load();
      
      // Create modal player
      try {
        this.modalPlayerInstance = new YT.Player(this.modalPlayer, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: 0,
            controls: 1,
            modestbranding: 1,
            rel: 0,
            showinfo: 0,
            playsinline: 1,
            iv_load_policy: 3,
            disablekb: 0,
            fs: 1,
            enablejsapi: 1,
            origin: window.location.origin
          },
          events: {
            onReady: (event) => {
              // Play with sound (requires user interaction which we have)
              try { event.target.playVideo(); } catch (e) {}
            }
          }
        });
      } catch (error) {
        console.warn('Failed to create modal player:', error);
        // Fallback: use iframe
        this.modalPlayer.innerHTML = `
          <iframe 
            src="${buildEmbedUrl(videoId, { autoplay: 1, mute: 0, controls: 1 })}" 
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
            style="width:100%;height:100%;border:none;"
            title="${this.escapeHtml(title)}"
          ></iframe>
        `;
      }
    }

    closeModal() {
      if (this.modal.hidden) return;
      
      // Stop modal player
      if (this.modalPlayerInstance) {
        try {
          this.modalPlayerInstance.stopVideo();
          this.modalPlayerInstance.destroy();
        } catch (error) {
          // Ignore
        }
        this.modalPlayerInstance = null;
      }
      
      // Clear fallback iframe
      this.modalPlayer.innerHTML = '';
      
      // Hide modal
      this.modal.hidden = true;
      document.body.style.overflow = '';
    }
  }

  // ==========================================================================
  // Hero Carousel
  // ==========================================================================
  class HeroCarousel {
    constructor() {
      this.carousel = $('.hero__carousel');
      this.slides = $$('.hero__slide', this.carousel);
      this.currentIndex = 0;
      this.interval = null;
      this.autoPlayDelay = 5000;
      this.transitionDuration = 1000;
      this.isAnimating = false;

      if (this.carousel && this.slides.length > 0) {
        this.init();
      }
    }

    init() {
      this.slides[0].classList.add('active');
      this.startAutoPlay();

      const hero = $('.hero');
      if (hero) {
        hero.addEventListener('mouseenter', () => this.pauseAutoPlay());
        hero.addEventListener('mouseleave', () => this.startAutoPlay());
      }

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.pauseAutoPlay();
        } else {
          this.startAutoPlay();
        }
      });
    }

    next() {
      if (this.isAnimating) return;
      this.isAnimating = true;

      const nextIndex = (this.currentIndex + 1) % this.slides.length;
      this.goToSlide(nextIndex);

      setTimeout(() => {
        this.isAnimating = false;
      }, this.transitionDuration);
    }

    goToSlide(index) {
      this.slides[this.currentIndex].classList.remove('active');
      this.slides[index].classList.add('active');
      this.currentIndex = index;
    }

    startAutoPlay() {
      this.pauseAutoPlay();
      this.interval = setInterval(() => this.next(), this.autoPlayDelay);
    }

    pauseAutoPlay() {
      if (this.interval) {
        clearInterval(this.interval);
        this.interval = null;
      }
    }
  }

  // ==========================================================================
  // Navigation
  // ==========================================================================
  class Navigation {
    constructor() {
      this.header = $('.header');
      this.toggle = $('.nav__toggle');
      this.menu = $('.nav__menu');
      this.links = $$('.nav__link', this.menu);
      this.lastScrollY = Math.max(0, window.scrollY);
      this.scrollThreshold = 100;
      this.scrollDeltaThreshold = 8;

      this.init();
    }

    init() {
      if (this.toggle && this.menu) {
        this.toggle.addEventListener('click', () => this.toggleMenu());
      }

      this.links.forEach(link => {
        link.addEventListener('click', () => this.closeMenu());
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeMenu();
      });

      window.addEventListener('scroll', throttle(() => this.handleScroll(), 16), { passive: true });

      $$('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', (e) => this.smoothScroll(e, anchor));
      });
    }

    toggleMenu() {
      const isExpanded = this.toggle.getAttribute('aria-expanded') === 'true';
      this.toggle.setAttribute('aria-expanded', !isExpanded);
      this.menu.classList.toggle('active');
      
      if (!isExpanded) {
        this.menu.style.setProperty('transform', 'translateY(0)', 'important');
        this.menu.style.setProperty('opacity', '1', 'important');
        this.menu.style.setProperty('visibility', 'visible', 'important');
      } else {
        this.menu.style.setProperty('transform', 'translateY(-100%)', 'important');
        this.menu.style.setProperty('opacity', '0', 'important');
        this.menu.style.setProperty('visibility', 'hidden', 'important');
      }
      
      document.body.style.overflow = isExpanded ? '' : 'hidden';
    }

    closeMenu() {
      this.toggle.setAttribute('aria-expanded', 'false');
      this.menu.classList.remove('active');
      document.body.style.overflow = '';
    }

handleScroll() {
      const currentScrollY = Math.max(0, window.scrollY);
      const delta = currentScrollY - this.lastScrollY;

      // Always show navbar at very top of page
      if (currentScrollY <= this.scrollThreshold) {
        this.header.classList.remove('is-hidden');
        this.header.classList.add('is-visible');
        this.lastScrollY = currentScrollY;
        return;
      }

      // Ignore tiny scroll movements to avoid flicker
      if (Math.abs(delta) < this.scrollDeltaThreshold) return;

      if (delta > 0) {
        // Scrolling down: slide navbar up and out of view
        this.header.classList.add('is-hidden');
        this.header.classList.remove('is-visible');
      } else {
        // Scrolling up: slide navbar down from the top
        this.header.classList.remove('is-hidden');
        this.header.classList.add('is-visible');
      }

      this.lastScrollY = currentScrollY;
    }

    smoothScroll(e, anchor) {
      const targetId = anchor.getAttribute('href');
      if (targetId === '#') return;

      const target = $(targetId);
      if (target) {
        e.preventDefault();
        const headerHeight = this.header.offsetHeight;
        const targetPosition = target.getBoundingClientRect().top + window.scrollY - headerHeight;

        window.scrollTo({
          top: targetPosition,
          behavior: 'smooth'
        });

        this.closeMenu();
      }
    }
  }

  // ==========================================================================
  // Scroll Animations (Intersection Observer)
  // ==========================================================================
  class ScrollAnimations {
    constructor() {
      this.elements = $$('[data-animate]');
      this.observer = null;
      this.init();
    }

    init() {
      if (this.elements.length === 0) return;

      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReducedMotion) {
        this.elements.forEach(el => el.classList.add('visible'));
        return;
      }

      this.observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            this.observer.unobserve(entry.target);
          }
        });
      }, {
        rootMargin: '0px 0px -10% 0px',
        threshold: 0.1
      });

      this.elements.forEach(el => this.observer.observe(el));
    }
  }

  // ==========================================================================
  // Counter Animation
  // ==========================================================================
  class CounterAnimation {
    constructor() {
      this.counters = $$('[data-count]');
      this.observer = null;
      this.visibleCounters = new Set();
      this.animations = new Map();
      this.onVisibilityChange = this.onVisibilityChange.bind(this);
      this.init();
    }

    init() {
      if (this.counters.length === 0) return;

      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReducedMotion) {
        this.counters.forEach(counter => {
          counter.textContent = `${counter.dataset.count}${counter.dataset.suffix || ''}`;
        });
        return;
      }

      this.observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          const counter = entry.target;
          if (entry.isIntersecting) {
            this.visibleCounters.add(counter);
            this.animateCounter(counter);
          } else {
            this.visibleCounters.delete(counter);
            this.resetCounter(counter);
          }
        });
      }, {
        threshold: 0.5
      });

      this.counters.forEach(counter => this.observer.observe(counter));
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    onVisibilityChange() {
      if (document.visibilityState !== 'visible') return;

      this.visibleCounters.forEach(counter => {
        this.animateCounter(counter);
      });
    }

    resetCounter(element) {
      this.cancelAnimation(element);
      element.textContent = `0${element.dataset.suffix || ''}`;
    }

    cancelAnimation(element) {
      const frame = this.animations.get(element);
      if (frame) {
        cancelAnimationFrame(frame);
        this.animations.delete(element);
      }
    }

    animateCounter(element) {
      this.cancelAnimation(element);

      const target = parseInt(element.dataset.count, 10);
      const suffix = element.dataset.suffix || '';
      const duration = 2000;
      const startTime = performance.now();
      element.textContent = `0${suffix}`;

      const updateCounter = (currentTime) => {
        const elapsed = currentTime - startTime;
        const progress = Math.min(Math.max(elapsed / duration, 0), 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(target * eased);
        element.textContent = `${current.toLocaleString()}${suffix}`;

        if (progress < 1) {
          this.animations.set(element, requestAnimationFrame(updateCounter));
        } else {
          this.animations.delete(element);
          element.textContent = `${target.toLocaleString()}${suffix}`;
        }
      };

      this.animations.set(element, requestAnimationFrame(updateCounter));
    }
  }

  // ==========================================================================
  // Contact Form Handling
  // ==========================================================================
  class ContactForm {
    constructor() {
      this.form = $('.contact__form');
      this.submitBtn = $('.contact__form button[type="submit"]');
      this.init();
    }

    init() {
      if (!this.form) return;

      this.form.addEventListener('submit', (e) => this.handleSubmit(e));

      $$('input, textarea', this.form).forEach(field => {
        field.addEventListener('blur', () => this.validateField(field));
        field.addEventListener('input', () => this.clearError(field));
      });
    }

    async handleSubmit(e) {
      e.preventDefault();

      if (!this.validateForm()) return;

      const originalText = this.submitBtn.querySelector('.btn__text').textContent;
      this.setLoading(true);

      try {
        const name = this.form.querySelector('#name')?.value.trim() || '';
        const email = this.form.querySelector('#email')?.value.trim() || '';
        const message = this.form.querySelector('#message')?.value.trim() || '';

        const response = await fetch(this.form.action, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({ name, email, message })
        });

        const result = await response.json().catch(() => ({}));

        if (response.ok && result.success) {
          this.showSuccess();
          this.form.reset();
        } else {
          throw new Error(result.error || 'Form submission failed');
        }
      } catch (error) {
        console.error('Form error:', error);
        this.showError(error.message || 'Something went wrong. Please try again or contact me directly.');
      } finally {
        this.setLoading(false, originalText);
      }
    }

    validateForm() {
      let isValid = true;
      $$('input[required], textarea[required]', this.form).forEach(field => {
        if (!this.validateField(field)) {
          isValid = false;
        }
      });
      return isValid;
    }

    validateField(field) {
      const value = field.value.trim();
      let isValid = true;
      let errorMessage = '';

      if (field.hasAttribute('required') && !value) {
        isValid = false;
        errorMessage = `${this.getFieldLabel(field)} is required`;
      } else if (field.type === 'email' && value && !this.isValidEmail(value)) {
        isValid = false;
        errorMessage = 'Please enter a valid email address';
      }

      this.showFieldError(field, isValid ? '' : errorMessage);
      return isValid;
    }

    getFieldLabel(field) {
      const label = $('label[for="' + field.id + '"]', this.form);
      return label ? label.textContent.replace('*', '').trim() : 'This field';
    }

    isValidEmail(email) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    showFieldError(field, message) {
      this.clearError(field);

      if (message) {
        field.setAttribute('aria-invalid', 'true');
        const errorEl = document.createElement('span');
        errorEl.className = 'form__error';
        errorEl.textContent = message;
        errorEl.style.cssText = 'display:block; color:#EF4444; font-size:var(--fs-xs); margin-top:var(--space-1);';
        field.parentNode.appendChild(errorEl);
        field.style.borderColor = '#EF4444';
      }
    }

    clearError(field) {
      field.removeAttribute('aria-invalid');
      field.style.borderColor = '';
      const errorEl = field.parentNode.querySelector('.form__error');
      if (errorEl) errorEl.remove();
    }

    setLoading(loading, originalText = '') {
      this.submitBtn.disabled = loading;
      const btnText = this.submitBtn.querySelector('.btn__text');
      if (loading) {
        btnText.textContent = 'Sending...';
        this.submitBtn.style.opacity = '0.7';
      } else {
        btnText.textContent = originalText || 'Send Message';
        this.submitBtn.style.opacity = '';
      }
    }

    showSuccess() {
      const successEl = document.createElement('div');
      successEl.className = 'form__success';
      successEl.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:var(--space-3); color:#22C55E;">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
          <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <strong>Message sent!</strong>
        <p>I'll get back to you within 24 hours.</p>
      `;
      successEl.style.cssText = 'text-align:center; padding:var(--space-8); color:var(--color-text-secondary);';

      this.form.innerHTML = '';
      this.form.appendChild(successEl);
    }

    showError(message) {
      const errorEl = document.createElement('div');
      errorEl.className = 'form__error-message';
      errorEl.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:var(--space-3); color:#EF4444;">
          <circle cx="12" cy="12" r="10"/>
          <line x1="15" y1="9" x2="9" y2="15"/>
          <line x1="9" y1="9" x2="15" y2="15"/>
        </svg>
        <p>${message}</p>
      `;
      errorEl.style.cssText = 'text-align:center; padding:var(--space-6); color:var(--color-text-secondary); background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); border-radius:var(--radius-md); margin-bottom:var(--space-4);';

      this.form.insertBefore(errorEl, this.form.firstChild);

      setTimeout(() => {
        errorEl.style.opacity = '0';
        errorEl.style.transition = 'opacity var(--transition-base)';
        setTimeout(() => errorEl.remove(), 300);
      }, 5000);
    }
  }

  // ==========================================================================
  // Aurora Star Background (decorative)
  // ==========================================================================
  class AuroraStarBackground {
    constructor() {
      this.lite = window.matchMedia('(max-width: 768px)').matches ||
        (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2);
      this.starColors = ['#22B5E8', '#8B5CF6', '#F472B6', '#ffffff'];
      this.blobPreset = [
        'left:-10%;top:-20%;width:min(50vmax,1000px);height:min(50vmax,1000px);background:radial-gradient(circle, rgba(139,92,246,0.30), rgba(139,92,246,0) 62%);animation:aur 20s ease-in-out infinite alternate;',
        'right:-15%;bottom:-25%;width:min(46vmax,1000px);height:min(46vmax,1000px);background:radial-gradient(circle, rgba(34,181,232,0.26), rgba(34,181,232,0) 62%);animation:aur 26s ease-in-out infinite alternate-reverse;'
      ];
      this.init();
    }

    init() {
      if ($('.bgm')) return;

      const sections = $$('.hero, .portfolio, .about, .contact');
      sections.forEach((section) => {
        const layer = document.createElement('div');
        layer.className = 'bgm';
        layer.setAttribute('aria-hidden', 'true');

        this.addBlobs(layer);
        this.addStars(layer);
        this.addRisingDots(layer);

        const fx = document.createElement('div');
        fx.className = 'bg-fxm';
        layer.appendChild(fx);

        const vignette = document.createElement('div');
        vignette.className = 'bg-vignette';
        layer.appendChild(vignette);

        const fade = document.createElement('div');
        fade.className = 'bg-fade';
        layer.appendChild(fade);

        section.prepend(layer);
      });
    }

    addBlobs(layer) {
      this.blobPreset.forEach(css => {
        const blob = document.createElement('i');
        blob.style.cssText = css;
        layer.appendChild(blob);
      });
    }

    addStars(layer) {
      const field = document.createElement('div');
      field.className = 'starfield';
      const count = this.lite ? 14 : 44;
      const fragment = document.createDocumentFragment();

      for (let i = 0; i < count; i++) {
        const size = 3 + (i % 3) * 2;
        const x = ((i * 173) % 1300) - 650;
        const y = ((i * 91) % 760) - 380;
        const delay = -((i % 9) * 0.6);

        const star = document.createElement('div');
        star.className = i % 3 === 1 ? 'star star--float' : 'star';
        star.style.left = `calc(50% + ${x}px)`;
        star.style.top = `calc(50% + ${y}px)`;
        star.style.width = `${size}px`;
        star.style.height = `${size}px`;
        star.style.setProperty('--star-color', this.starColors[i % this.starColors.length]);
        star.style.animationDelay = `${delay}s`;

        const twinkle = document.createElement('span');
        twinkle.className = 'star__tw';
        twinkle.style.animationDelay = `${delay}s`;

        star.appendChild(twinkle);
        fragment.appendChild(star);
      }

      field.appendChild(fragment);
      layer.appendChild(field);
    }

    addRisingDots(layer) {
      const colors = ['#8B5CF6', '#22B5E8'];
      for (let i = 0; i < 8; i++) {
        const dot = document.createElement('b');
        const size = 3 + (i % 3) * 2;
        dot.style.cssText =
          `left:${8 + i * 12}%;width:${size}px;height:${size}px;` +
          `background:${colors[i % 2]};animation-duration:${14 + i * 2}s;` +
          `animation-delay:-${i * 3}s;`;
        layer.appendChild(dot);
      }
    }
  }

  // ==========================================================================
  // Initialize All Components
  // ==========================================================================
  function init() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initComponents);
    } else {
      initComponents();
    }
  }

  function initComponents() {
    new AuroraStarBackground();
    addAnimationAttributes();

    // Initialize new design elements
    new HeroCarousel();
    new Navigation();
    window.ScrollAnimationsInstance = new ScrollAnimations();
    new CounterAnimation();
    new ContactForm();
    
    // Only initialize YouTubeGallery if portfolio grid exists
    if ($('#portfolio-grid')) {
      new YouTubeGallery();
    }
  }

  function addAnimationAttributes() {
    $$('.section-header').forEach((el, i) => {
      el.setAttribute('data-animate', 'fade-up');
      el.style.setProperty('--delay', `${i * 100}ms`);
    });

    $('.about__visual')?.setAttribute('data-animate', 'fade-up');
    $('.about__content')?.setAttribute('data-animate', 'fade-up');
    $$('.about__skill').forEach((el, i) => {
      el.setAttribute('data-animate', 'fade-up');
      el.style.setProperty('--delay', `${i * 100}ms`);
    });

    $$('.contact-card').forEach((el, i) => {
      el.setAttribute('data-animate', 'fade-up');
      el.style.setProperty('--delay', `${i * 100}ms`);
    });
    $('.contact__social')?.setAttribute('data-animate', 'fade-up');
    $('.contact__form')?.setAttribute('data-animate', 'fade-up');
  }

  init();

})();